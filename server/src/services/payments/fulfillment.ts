import type { Logger } from 'pino';
import type { Db } from '../../lib/prisma.js';
import { notify } from '../../lib/notify.js';
import { getSettings, splitSale } from '../settings.js';
import { subscriptionPaidThrough } from '../access.js';

const DAY = 86_400_000;

export type SettleOutcome = 'fulfilled' | 'already_settled' | 'pending' | 'failed' | 'amount_mismatch' | 'unknown_payment';

export interface ProviderResult {
  /** Duitku: 00 success, 01 pending, 02 canceled/failed */
  statusCode: string;
  amount: number;
  reference: string | null;
}

/**
 * Applies a provider-confirmed result to a payment. Idempotent and race-safe:
 * the PENDING -> PAID transition is a conditional update inside the same DB transaction
 * that grants access, so a payment can only ever be fulfilled once.
 */
export async function settlePayment(db: Db, log: Logger, merchantOrderId: string, result: ProviderResult): Promise<SettleOutcome> {
  const payment = await db.payment.findUnique({ where: { merchantOrderId }, include: { note: { select: { id: true, title: true, authorId: true } } } });
  if (!payment) return 'unknown_payment';

  if (result.statusCode === '01') return payment.status === 'PAID' ? 'already_settled' : 'pending';

  if (result.statusCode !== '00') {
    const changed = await db.payment.updateMany({ where: { id: payment.id, status: 'PENDING' }, data: { status: 'FAILED', failureReason: `Provider status ${result.statusCode}` } });
    if (changed.count) {
      await notify(db, payment.userId, { type: 'PAYMENT_FAILED', title: 'Payment not completed', body: `Order ${payment.merchantOrderId} was canceled or failed. No access was granted.`, link: '/purchases' });
    }
    return changed.count ? 'failed' : 'already_settled';
  }

  if (!Number.isFinite(result.amount) || Math.round(result.amount) !== payment.amount) {
    log.error({ merchantOrderId, expected: payment.amount, got: result.amount }, 'payment amount mismatch - not fulfilled');
    await db.payment.update({ where: { id: payment.id }, data: { failureReason: `AMOUNT_MISMATCH: expected ${payment.amount}, provider reported ${result.amount}` } });
    await db.auditLog.create({ data: { action: 'payment.amount_mismatch', entityType: 'Payment', entityId: payment.id, metadata: { expected: payment.amount, got: result.amount } } });
    return 'amount_mismatch';
  }

  const settings = await getSettings(db);
  return db.$transaction(async (tx) => {
    const claimed = await tx.payment.updateMany({
      where: { id: payment.id, status: { in: ['PENDING', 'FAILED', 'EXPIRED'] }, fulfilledAt: null },
      data: { status: 'PAID', paidAt: new Date(), providerReference: result.reference ?? payment.providerReference, failureReason: null },
    });
    if (claimed.count === 0) return 'already_settled' as const;

    if (payment.purpose === 'NOTE_PURCHASE' && payment.note) {
      const existing = await tx.purchase.findUnique({ where: { userId_noteId: { userId: payment.userId, noteId: payment.note.id } } });
      if (existing) {
        // Paid twice for the same note: keep the money trail and flag for a manual refund.
        await tx.payment.update({ where: { id: payment.id }, data: { fulfilledAt: new Date(), failureReason: 'DUPLICATE_PURCHASE_REFUND_REQUIRED' } });
        await tx.auditLog.create({ data: { action: 'payment.duplicate_purchase', entityType: 'Payment', entityId: payment.id } });
        return 'fulfilled' as const;
      }
      const split = splitSale(payment.amount, settings.commissionRate);
      await tx.purchase.create({ data: { userId: payment.userId, noteId: payment.note.id, paymentId: payment.id, amount: payment.amount, ...split } });
      await notify(tx, payment.userId, { type: 'PAYMENT_SUCCEEDED', title: 'Purchase complete', body: `You now own “${payment.note.title}”.`, link: `/note/${payment.note.id}` });
    } else if (payment.purpose === 'SUBSCRIPTION') {
      const paidThrough = await subscriptionPaidThrough(tx, payment.userId);
      const start = paidThrough && paidThrough.getTime() > Date.now() ? paidThrough : new Date();
      const end = new Date(start.getTime() + settings.subscriptionDays * DAY);
      await tx.subscription.create({ data: { userId: payment.userId, paymentId: payment.id, amount: payment.amount, currentPeriodStart: start, currentPeriodEnd: end } });
      await notify(tx, payment.userId, {
        type: 'PAYMENT_SUCCEEDED',
        title: 'Student Pass active',
        body: `Your Student Pass is paid through ${end.toISOString().slice(0, 10)}.`,
        link: '/subscribe',
      });
    }
    await tx.payment.update({ where: { id: payment.id }, data: { fulfilledAt: new Date() } });
    return 'fulfilled' as const;
  });
}
