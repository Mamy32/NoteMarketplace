import { Router } from 'express';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import type { Ctx } from '../app.js';
import { AppError, conflict, notFound, serviceUnavailable } from '../lib/errors.js';
import { ok, pageMeta, pageQuery, param, skipTake } from '../lib/http.js';
import { sha256 } from '../lib/crypto.js';
import { audit } from '../lib/audit.js';
import { currentUser, requireAuth, requireVerified } from '../middleware/auth.js';
import { activeSubscription, subscriptionPaidThrough } from '../services/access.js';
import { getSettings } from '../services/settings.js';
import { settlePayment } from '../services/payments/fulfillment.js';
import { PaymentGatewayError, type PaymentGateway } from '../services/payments/duitku.js';
import type { Payment } from '../generated/prisma/client.js';

const purposeSchema = z.discriminatedUnion('purpose', [
  z.object({ purpose: z.literal('SUBSCRIPTION') }),
  z.object({ purpose: z.literal('NOTE_PURCHASE'), noteId: z.string().min(1) }),
]);

const paymentDto = (p: Payment & { note?: { id: string; title: string } | null }) => ({
  id: p.id,
  merchantOrderId: p.merchantOrderId,
  purpose: p.purpose,
  amount: p.amount,
  currency: p.currency,
  status: p.status,
  paymentMethod: p.paymentMethod,
  paymentUrl: p.status === 'PENDING' ? p.paymentUrl : null,
  expiresAt: p.expiresAt,
  paidAt: p.paidAt,
  createdAt: p.createdAt,
  note: p.note ? { id: p.note.id, title: p.note.title } : null,
});

export function paymentsRouter(ctx: Ctx) {
  const { db, env, log, limiters } = ctx;
  const r = Router();

  const gateway = (): PaymentGateway => {
    if (!ctx.payments) throw serviceUnavailable('PAYMENTS_NOT_CONFIGURED', 'Payments are not available yet. The payment provider has not been configured.');
    return ctx.payments;
  };

  /** Server-side price lookup. The client never sends an amount. */
  async function priceFor(userId: string, input: z.infer<typeof purposeSchema>) {
    const settings = await getSettings(db);
    if (input.purpose === 'SUBSCRIPTION') return { amount: settings.subscriptionPrice, noteId: null, description: `BombaNotes Student Pass (${settings.subscriptionDays} days)` };
    const note = await db.note.findUnique({ where: { id: input.noteId } });
    if (!note || note.deletedAt || note.status !== 'APPROVED') throw notFound('Note');
    if (note.accessType !== 'PREMIUM' || note.price <= 0) throw conflict('NOT_FOR_SALE', 'This note is free.');
    if (note.authorId === userId) throw conflict('OWN_NOTE', 'You cannot buy your own note.');
    if (await db.purchase.findUnique({ where: { userId_noteId: { userId, noteId: note.id } } })) throw conflict('ALREADY_OWNED', 'You already own this note.');
    return { amount: note.price, noteId: note.id, description: `BombaNotes note: ${note.title}` };
  }

  r.get('/payments/methods', requireVerified, async (req, res) => {
    const me = currentUser(req);
    const input = purposeSchema.parse(req.query);
    const g = gateway();
    const { amount } = await priceFor(me.id, input);
    try {
      res.json(ok({ amount, methods: await g.getPaymentMethods(amount) }));
    } catch (err) {
      req.log.error({ err }, 'duitku payment methods failed');
      throw new AppError(502, 'PAYMENT_PROVIDER_ERROR', 'The payment provider is not responding. Try again in a moment.');
    }
  });

  r.post('/payments/checkout', requireVerified, limiters.checkout, async (req, res) => {
    const me = currentUser(req);
    const input = purposeSchema.and(z.object({ paymentMethod: z.string().regex(/^[A-Z0-9]{2}$/, 'Choose a payment method.') })).parse(req.body);
    const g = gateway();
    const { amount, noteId, description } = await priceFor(me.id, input);

    // Reuse an open checkout for the same item and method instead of creating duplicates.
    const open = await db.payment.findFirst({
      where: { userId: me.id, purpose: input.purpose, noteId, status: 'PENDING', paymentMethod: input.paymentMethod, amount, expiresAt: { gt: new Date(Date.now() + 5 * 60_000) } },
      orderBy: { createdAt: 'desc' },
    });
    if (open?.paymentUrl) return res.json(ok({ ...paymentDto(open), reused: true }));

    const merchantOrderId = `BN${Date.now().toString(36).toUpperCase()}${randomBytes(3).toString('hex').toUpperCase()}`;
    const expiresAt = new Date(Date.now() + env.DUITKU_EXPIRY_MINUTES * 60_000);
    const payment = await db.payment.create({
      data: { userId: me.id, purpose: input.purpose, noteId, merchantOrderId, amount, status: 'PENDING', paymentMethod: input.paymentMethod, expiresAt },
    });
    const profile = await db.profile.findUnique({ where: { userId: me.id } });
    try {
      const tx = await g.createTransaction({
        merchantOrderId,
        amount,
        paymentMethod: input.paymentMethod,
        productDetails: description,
        email: me.email,
        customerName: profile?.fullName ?? 'BombaNotes',
        callbackUrl: env.DUITKU_CALLBACK_URL ?? `${env.API_PUBLIC_URL.replace(/\/$/, '')}/api/payments/webhook`,
        returnUrl: env.DUITKU_RETURN_URL ?? `${env.APP_URL.replace(/\/$/, '')}/#/payment/return`,
        expiryMinutes: env.DUITKU_EXPIRY_MINUTES,
      });
      const updated = await db.payment.update({ where: { id: payment.id }, data: { providerReference: tx.reference, paymentUrl: tx.paymentUrl } });
      await audit(db, req, { action: 'payment.checkout_created', entityType: 'Payment', entityId: payment.id, metadata: { purpose: input.purpose, amount } });
      res.status(201).json(ok(paymentDto(updated)));
    } catch (err) {
      await db.payment.update({ where: { id: payment.id }, data: { status: 'FAILED', failureReason: err instanceof Error ? err.message.slice(0, 300) : 'gateway error' } });
      req.log.error({ err, body: err instanceof PaymentGatewayError ? err.responseBody : undefined }, 'duitku checkout failed');
      throw new AppError(502, 'PAYMENT_PROVIDER_ERROR', 'We could not start the payment. Please try again or choose another method.');
    }
  });

  /**
   * Duitku callback (server-to-server, application/x-www-form-urlencoded).
   * Access is granted only when: signature valid AND merchant code matches AND a fresh
   * transactionStatus query confirms success with the exact stored amount.
   */
  r.post('/payments/webhook', async (req, res) => {
    const g = gateway();
    const p = Object.fromEntries(Object.entries(req.body ?? {}).map(([k, v]) => [k, String(v)])) as Record<string, string>;
    const merchantOrderId = (p.merchantOrderId ?? '').slice(0, 64);
    const signatureValid = g.verifyCallback(p);
    const eventKey = sha256(`${merchantOrderId}|${p.resultCode}|${p.reference}|${p.amount}|${signatureValid}`);
    const payload = { ...p, signature: p.signature ? '[redacted]' : undefined };

    if (!signatureValid) {
      log.warn({ merchantOrderId }, 'rejected payment callback with invalid signature');
      await db.paymentWebhookEvent.createMany({
        data: [{ provider: 'DUITKU', merchantOrderId, eventKey, signatureValid: false, payload, outcome: 'invalid_signature', processedAt: new Date() }],
        skipDuplicates: true,
      });
      throw new AppError(400, 'INVALID_SIGNATURE', 'Invalid signature.');
    }

    const payment = await db.payment.findUnique({ where: { merchantOrderId } });
    // INSERT ... ON CONFLICT DO NOTHING: safe when Duitku delivers the same callback concurrently.
    await db.paymentWebhookEvent.createMany({
      data: [{ provider: 'DUITKU', merchantOrderId, eventKey, signatureValid: true, payload, paymentId: payment?.id ?? null }],
      skipDuplicates: true,
    });
    const event = await db.paymentWebhookEvent.findUniqueOrThrow({ where: { eventKey } });
    if (event.processedAt) return res.status(200).send('SUCCESS'); // duplicate delivery
    if (!payment) {
      await db.paymentWebhookEvent.update({ where: { id: event.id }, data: { outcome: 'unknown_payment', processedAt: new Date() } });
      throw notFound('Payment');
    }
    if (Number(p.amount) !== payment.amount) {
      await db.paymentWebhookEvent.update({ where: { id: event.id }, data: { outcome: 'amount_mismatch', processedAt: new Date() } });
      await audit(db, null, { action: 'payment.callback_amount_mismatch', entityType: 'Payment', entityId: payment.id, metadata: { expected: payment.amount, got: p.amount } });
      throw new AppError(400, 'AMOUNT_MISMATCH', 'Amount does not match.');
    }

    let outcome: string;
    if (p.resultCode === '00') {
      // Never trust the callback alone: confirm with the provider (network errors -> 5xx so Duitku retries).
      const status = await g.checkStatus(merchantOrderId);
      outcome = await settlePayment(db, log, merchantOrderId, { statusCode: status.statusCode, amount: status.amount, reference: status.reference ?? p.reference ?? null });
    } else {
      outcome = await settlePayment(db, log, merchantOrderId, { statusCode: '02', amount: payment.amount, reference: p.reference ?? null });
    }
    await db.paymentWebhookEvent.update({ where: { id: event.id }, data: { outcome, processedAt: new Date() } });
    res.status(200).send('SUCCESS');
  });

  r.get('/payments/history', requireAuth, async (req, res) => {
    const me = currentUser(req);
    const { page, pageSize } = pageQuery.parse(req.query);
    const [rows, total] = await Promise.all([
      db.payment.findMany({ where: { userId: me.id }, orderBy: { createdAt: 'desc' }, ...skipTake(page, pageSize), include: { note: { select: { id: true, title: true } } } }),
      db.payment.count({ where: { userId: me.id } }),
    ]);
    res.json(ok(rows.map(paymentDto), pageMeta(page, pageSize, total)));
  });

  const ownPayment = async (userId: string, where: { id: string } | { merchantOrderId: string }) => {
    const p = await db.payment.findUnique({ where: where as { id: string }, include: { note: { select: { id: true, title: true } } } });
    if (!p || p.userId !== userId) throw notFound('Payment');
    return p;
  };

  r.get('/payments/order/:merchantOrderId', requireAuth, async (req, res) => {
    res.json(ok(paymentDto(await ownPayment(currentUser(req).id, { merchantOrderId: param(req, 'merchantOrderId') }))));
  });

  /** Re-checks a pending payment with the provider (covers a missed or delayed callback). */
  r.post('/payments/:id/refresh', requireAuth, async (req, res) => {
    const me = currentUser(req);
    let p = await ownPayment(me.id, { id: param(req, 'id') });
    if (p.status === 'PENDING' && p.providerReference) {
      const g = gateway();
      const status = await g.checkStatus(p.merchantOrderId).catch((err) => {
        req.log.warn({ err }, 'status check failed');
        return null;
      });
      if (status) await settlePayment(db, log, p.merchantOrderId, { statusCode: status.statusCode, amount: status.amount, reference: status.reference });
      p = await ownPayment(me.id, { id: p.id });
      if (p.status === 'PENDING' && p.expiresAt && p.expiresAt.getTime() < Date.now() && status?.statusCode !== '00') {
        await db.payment.updateMany({ where: { id: p.id, status: 'PENDING' }, data: { status: 'EXPIRED' } });
        p = await ownPayment(me.id, { id: p.id });
      }
    }
    res.json(ok(paymentDto(p)));
  });

  r.get('/subscriptions/me', requireAuth, async (req, res) => {
    const me = currentUser(req);
    const settings = await getSettings(db);
    const [sub, history] = await Promise.all([
      activeSubscription(db, me.id),
      db.subscription.findMany({ where: { userId: me.id }, orderBy: { currentPeriodStart: 'desc' }, take: 24 }),
    ]);
    res.json(
      ok({
        active: Boolean(sub),
        currentPeriodEnd: sub ? await subscriptionPaidThrough(db, me.id) : null,
        price: settings.subscriptionPrice,
        periodDays: settings.subscriptionDays,
        paymentsEnabled: Boolean(ctx.payments),
        autoRenew: false,
        history: history.map((s) => ({ id: s.id, status: s.status, amount: s.amount, start: s.currentPeriodStart, end: s.currentPeriodEnd })),
      }),
    );
  });

  return r;
}
