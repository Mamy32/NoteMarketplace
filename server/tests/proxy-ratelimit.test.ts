import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client, createTestContext, registerUser, resetDb, type TestCtx } from './helpers.js';

// Production path: visitor -> Vercel rewrite (sets X-Forwarded-For: <visitor>) -> Cloud Run / Railway edge
// (appends the Vercel address) -> API. TRUST_PROXY=2 must resolve the visitor, not Vercel.
let ctx: TestCtx;

beforeAll(async () => {
  ctx = await createTestContext({ rateLimit: true, env: { TRUST_PROXY: '2' } });
  await resetDb(ctx.db);
});
afterAll(async () => ctx.db.$disconnect());

describe('client IP behind Vercel + Cloud Run (TRUST_PROXY=2)', () => {
  it('resolves the visitor IP, not the proxy, and only admins can see the check', async () => {
    const admin = await registerUser(ctx, { role: 'ADMIN' });
    const r = await admin.client.get('/api/admin/debug/client-ip').set('X-Forwarded-For', '203.0.113.7, 198.51.100.9');
    expect(r.status).toBe(200);
    expect(r.body.data.ip).toBe('203.0.113.7');
    expect(r.body.data.trustProxy).toBe(2);

    const student = await registerUser(ctx);
    const denied = await student.client.get('/api/admin/debug/client-ip');
    expect(denied.status).toBe(403);
  });
});

describe('login limits', () => {
  it('block password guessing on one account even when the attacker rotates forged IPs', async () => {
    const victim = await registerUser(ctx);
    const attacker = await new Client(ctx.app).init();
    const statuses: number[] = [];
    for (let i = 0; i < 31; i++) {
      const r = await attacker.agent
        .post('/api/auth/login')
        .set('X-CSRF-Token', attacker.csrf)
        .set('X-Forwarded-For', `198.18.${Math.floor(i / 250)}.${(i % 250) + 1}, 198.51.100.9`)
        .send({ email: victim.email, password: `wrong-guess-${i}` });
      statuses.push(r.status);
    }
    expect(statuses.slice(0, 30).every((s) => s === 401)).toBe(true);
    expect(statuses[30]).toBe(429);

    // Even the right password is refused until the window passes.
    const real = await attacker.agent
      .post('/api/auth/login')
      .set('X-CSRF-Token', attacker.csrf)
      .set('X-Forwarded-For', '198.18.9.9, 198.51.100.9')
      .send({ email: victim.email, password: victim.password });
    expect(real.status).toBe(429);
  });

  it('do not lock out other accounts on the same network', async () => {
    const other = await registerUser(ctx);
    const c = await new Client(ctx.app).init();
    const r = await c.agent
      .post('/api/auth/login')
      .set('X-CSRF-Token', c.csrf)
      .set('X-Forwarded-For', '198.18.0.1, 198.51.100.9')
      .send({ email: other.email, password: other.password });
    expect(r.status).toBe(200);
  });
});
