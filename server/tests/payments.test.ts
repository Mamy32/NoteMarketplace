import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import supertest from 'supertest';
import { API_KEY, approve, createNoteWithFile, createTestContext, registerUser, resetDb, type TestCtx } from './helpers.js';

let ctx: TestCtx;
let noteId: string;
let author: Awaited<ReturnType<typeof registerUser>>;

beforeAll(async () => {
  ctx = await createTestContext();
  await resetDb(ctx.db);
  author = await registerUser(ctx, { role: 'CONTRIBUTOR' });
  noteId = await createNoteWithFile(ctx, author.client, { accessType: 'PREMIUM', price: 20000, title: 'Premium Database Normalization Pack' });
  await approve(ctx, noteId, author.client);
});
afterAll(async () => ctx.db.$disconnect());

const webhook = (body: Record<string, string>) => supertest(ctx.app).post('/api/payments/webhook').type('form').send(body);

async function checkout(client: Awaited<ReturnType<typeof registerUser>>['client'], body: object) {
  const res = await client.post('/api/payments/checkout', { paymentMethod: 'SP', ...body });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.data as { merchantOrderId: string; amount: number; paymentUrl: string; id: string };
}

describe('Duitku checkout and webhooks', () => {
  it('lists payment methods and creates a pending checkout priced on the server', async () => {
    const buyer = await registerUser(ctx);
    const methods = await buyer.client.get(`/api/payments/methods?purpose=NOTE_PURCHASE&noteId=${noteId}`);
    expect(methods.body.data).toMatchObject({ amount: 20000, methods: [{ method: 'SP' }] });
    const p = await checkout(buyer.client, { purpose: 'NOTE_PURCHASE', noteId, amount: 1 });
    expect(p.amount).toBe(20000);
    expect(p.paymentUrl).toContain('sandbox.duitku.com');
    expect((await ctx.db.payment.findUniqueOrThrow({ where: { id: p.id } })).status).toBe('PENDING');
    // Frontend "success" means nothing: still no access.
    expect((await buyer.client.post(`/api/notes/${noteId}/download`)).status).toBe(403);
  });

  it('grants access after a valid, provider-confirmed webhook, and pays the creator their share', async () => {
    const buyer = await registerUser(ctx);
    const p = await checkout(buyer.client, { purpose: 'NOTE_PURCHASE', noteId });
    const res = await webhook(ctx.duitku.callback(p.merchantOrderId, 20000));
    expect(res.status).toBe(200);
    const purchase = await ctx.db.purchase.findUniqueOrThrow({ where: { userId_noteId: { userId: buyer.id, noteId } } });
    expect(purchase).toMatchObject({ amount: 20000, platformFee: 3000, creatorEarning: 17000 });
    expect((await ctx.db.payment.findUniqueOrThrow({ where: { id: p.id } })).status).toBe('PAID');
    expect((await buyer.client.post(`/api/notes/${noteId}/download`)).status).toBe(200);
    const dash = await author.client.get('/api/dashboard/contributor');
    expect(dash.body.data.sales).toMatchObject({ count: 1, gross: 20000, earnings: 17000 });
  });

  it('rejects a webhook with an invalid signature', async () => {
    const buyer = await registerUser(ctx);
    const p = await checkout(buyer.client, { purpose: 'NOTE_PURCHASE', noteId });
    const res = await webhook(ctx.duitku.callback(p.merchantOrderId, 20000, '00', { signatureKey: 'attacker-key' }));
    expect(res.status).toBe(400);
    expect((await ctx.db.payment.findUniqueOrThrow({ where: { id: p.id } })).status).toBe('PENDING');
    expect(await ctx.db.purchase.count({ where: { userId: buyer.id } })).toBe(0);
    const wrongMerchant = await webhook(ctx.duitku.callback(p.merchantOrderId, 20000, '00', { merchantCode: 'DOTHER' }));
    expect(wrongMerchant.status).toBe(400);
  });

  it('processes duplicate webhooks only once (idempotent)', async () => {
    const buyer = await registerUser(ctx);
    const p = await checkout(buyer.client, { purpose: 'SUBSCRIPTION' });
    const body = ctx.duitku.callback(p.merchantOrderId, 25000);
    const results = await Promise.all([webhook(body), webhook(body), webhook(body)]);
    expect(results.every((r) => r.status === 200)).toBe(true);
    expect(await ctx.db.subscription.count({ where: { userId: buyer.id } })).toBe(1);
    expect(await ctx.db.paymentWebhookEvent.count({ where: { merchantOrderId: p.merchantOrderId } })).toBe(1);
  });

  it('refuses to fulfil when the amount does not match (callback or provider status)', async () => {
    const buyer = await registerUser(ctx);
    const p = await checkout(buyer.client, { purpose: 'SUBSCRIPTION' });
    // Correctly signed callback for the wrong amount.
    const res = await webhook({ ...ctx.duitku.callback(p.merchantOrderId, 1000) });
    expect(res.status).toBe(400);
    // Callback amount right, but the provider's own status reports a different amount.
    const p2 = await checkout((await registerUser(ctx)).client, { purpose: 'SUBSCRIPTION' });
    ctx.duitku.status.set(p2.merchantOrderId, { statusCode: '00', amount: 100 });
    expect((await webhook(ctx.duitku.callback(p2.merchantOrderId, 25000))).status).toBe(200);
    const pay = await ctx.db.payment.findUniqueOrThrow({ where: { id: p2.id } });
    expect(pay.status).toBe('PENDING');
    expect(pay.failureReason).toMatch(/AMOUNT_MISMATCH/);
    expect(await ctx.db.subscription.count({ where: { paymentId: p2.id } })).toBe(0);
  });

  it('marks failed transactions as FAILED and grants nothing', async () => {
    const buyer = await registerUser(ctx);
    const p = await checkout(buyer.client, { purpose: 'NOTE_PURCHASE', noteId });
    expect((await webhook(ctx.duitku.callback(p.merchantOrderId, 20000, '01'))).status).toBe(200);
    expect((await ctx.db.payment.findUniqueOrThrow({ where: { id: p.id } })).status).toBe('FAILED');
    expect((await buyer.client.post(`/api/notes/${noteId}/download`)).status).toBe(403);
    expect(await ctx.db.notification.count({ where: { userId: buyer.id, type: 'PAYMENT_FAILED' } })).toBe(1);
  });

  it('does not fulfil a success callback that the provider still reports as pending', async () => {
    const buyer = await registerUser(ctx);
    const p = await checkout(buyer.client, { purpose: 'SUBSCRIPTION' });
    ctx.duitku.status.set(p.merchantOrderId, { statusCode: '01' });
    expect((await webhook(ctx.duitku.callback(p.merchantOrderId, 25000))).status).toBe(200);
    expect((await ctx.db.payment.findUniqueOrThrow({ where: { id: p.id } })).status).toBe('PENDING');
    // Later the provider confirms; the user-triggered refresh settles it.
    ctx.duitku.status.set(p.merchantOrderId, { statusCode: '00' });
    const refreshed = await buyer.client.post(`/api/payments/${p.id}/refresh`);
    expect(refreshed.body.data.status).toBe('PAID');
    expect((await buyer.client.get('/api/subscriptions/me')).body.data.active).toBe(true);
  });

  it('a Student Pass unlocks premium notes and renewals extend the paid-through date', async () => {
    const buyer = await registerUser(ctx);
    const first = await checkout(buyer.client, { purpose: 'SUBSCRIPTION' });
    await webhook(ctx.duitku.callback(first.merchantOrderId, 25000));
    const dl = await buyer.client.post(`/api/notes/${noteId}/download`);
    expect(dl.status).toBe(200);
    expect(dl.body.data.basis).toBe('SUBSCRIPTION');
    const end1 = new Date((await buyer.client.get('/api/subscriptions/me')).body.data.currentPeriodEnd).getTime();
    const second = await checkout(buyer.client, { purpose: 'SUBSCRIPTION' });
    await webhook(ctx.duitku.callback(second.merchantOrderId, 25000));
    const end2 = new Date((await buyer.client.get('/api/subscriptions/me')).body.data.currentPeriodEnd).getTime();
    expect(Math.round((end2 - end1) / 86_400_000)).toBe(30);
  });

  it('blocks buying your own note or a note you already own', async () => {
    expect((await author.client.post('/api/payments/checkout', { purpose: 'NOTE_PURCHASE', noteId, paymentMethod: 'SP' })).body.error.code).toBe('OWN_NOTE');
    const buyer = await registerUser(ctx);
    const p = await checkout(buyer.client, { purpose: 'NOTE_PURCHASE', noteId });
    await webhook(ctx.duitku.callback(p.merchantOrderId, 20000));
    expect((await buyer.client.post('/api/payments/checkout', { purpose: 'NOTE_PURCHASE', noteId, paymentMethod: 'SP' })).body.error.code).toBe('ALREADY_OWNED');
  });

  it('answers 503 (never a fake success) when Duitku is not configured', async () => {
    const off = await createTestContext({ payments: false });
    const u = await registerUser(off);
    const res = await u.client.post('/api/payments/checkout', { purpose: 'SUBSCRIPTION', paymentMethod: 'SP' });
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('PAYMENTS_NOT_CONFIGURED');
    await off.db.$disconnect();
  });

  it('uses the real API key for signatures (sanity check of the fixture)', () => {
    expect(API_KEY).toBe('test-duitku-api-key');
  });
});
