import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client, createTestContext, registerUser, resetDb, uniqueEmail, type TestCtx } from './helpers.js';

let ctx: TestCtx;
beforeAll(async () => {
  ctx = await createTestContext();
  await resetDb(ctx.db);
});
afterAll(async () => ctx.db.$disconnect());

const tokenFrom = (text: string, route: string) => new URL(text.match(new RegExp(`https?://\\S+#${route}\\?token=\\S+`))![0].replace('#', '')).searchParams.get('token')!;

async function registerBody(email: string, password = 'CorrectHorse42') {
  const uni = await ctx.db.university.findFirstOrThrow();
  const faculty = await ctx.db.faculty.findFirstOrThrow();
  return { fullName: 'Nadia Pramesti', email, universityId: uni.id, facultyId: faculty.id, major: 'Computer Science', studentId: '2602123456', password, confirmPassword: password };
}

describe('registration', () => {
  it('creates an unverified STUDENT, sets an HTTP-only session cookie and emails a verification link', async () => {
    const c = await new Client(ctx.app).init();
    const email = uniqueEmail('reg');
    const res = await c.post('/api/auth/register', await registerBody(email));
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ email, role: 'STUDENT', emailVerified: false });
    const cookie = res.headers['set-cookie'] as unknown as string[];
    expect(cookie.some((c) => c.startsWith('bn_session=') && /HttpOnly/i.test(c) && /SameSite=Lax/i.test(c))).toBe(true);
    expect(ctx.email.last(email)?.subject).toMatch(/verify/i);
    const user = await ctx.db.user.findUniqueOrThrow({ where: { email } });
    expect(user.passwordHash.startsWith('$argon2id$')).toBe(true);
  });

  it('ignores a role sent by the client', async () => {
    const c = await new Client(ctx.app).init();
    const email = uniqueEmail('role');
    const res = await c.post('/api/auth/register', { ...(await registerBody(email)), role: 'ADMIN' });
    expect(res.status).toBe(201);
    expect(res.body.data.role).toBe('STUDENT');
  });

  it('rejects a duplicate email', async () => {
    const email = uniqueEmail('dup');
    await (await new Client(ctx.app).init()).post('/api/auth/register', await registerBody(email));
    const res = await (await new Client(ctx.app).init()).post('/api/auth/register', await registerBody(email.toUpperCase()));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('EMAIL_TAKEN');
  });

  it('rejects weak passwords and mismatched confirmation', async () => {
    const c = await new Client(ctx.app).init();
    const weak = await c.post('/api/auth/register', await registerBody(uniqueEmail(), 'short'));
    expect(weak.status).toBe(400);
    const mismatch = await c.post('/api/auth/register', { ...(await registerBody(uniqueEmail())), confirmPassword: 'Different123456' });
    expect(mismatch.status).toBe(400);
    expect(mismatch.body.error.details.some((d: { path: string }) => d.path === 'confirmPassword')).toBe(true);
  });

  it('rejects state-changing requests without a CSRF token', async () => {
    const c = new Client(ctx.app);
    const res = await c.agent.post('/api/auth/register').send(await registerBody(uniqueEmail()));
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CSRF_FAILED');
  });
});

describe('login, logout and sessions', () => {
  it('logs in with the right password and rejects a wrong one', async () => {
    const { email, password } = await registerUser(ctx);
    const c = await new Client(ctx.app).init();
    const bad = await c.post('/api/auth/login', { email, password: 'WrongPassword99' });
    expect(bad.status).toBe(401);
    expect(bad.body.error.code).toBe('INVALID_CREDENTIALS');
    const unknown = await c.post('/api/auth/login', { email: uniqueEmail('nobody'), password });
    expect(unknown.status).toBe(401);
    const good = await c.post('/api/auth/login', { email, password });
    expect(good.status).toBe(200);
    expect((await c.get('/api/auth/me')).status).toBe(200);
  });

  it('logout revokes the session', async () => {
    const { client } = await registerUser(ctx);
    expect((await client.get('/api/auth/me')).status).toBe(200);
    expect((await client.post('/api/auth/logout')).status).toBe(200);
    expect((await client.get('/api/auth/me')).status).toBe(401);
  });

  it('expired sessions are rejected (absolute and idle timeout)', async () => {
    const a = await registerUser(ctx);
    await ctx.db.session.updateMany({ where: { userId: a.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await a.client.get('/api/auth/me')).status).toBe(401);

    const b = await registerUser(ctx);
    await ctx.db.session.updateMany({ where: { userId: b.id }, data: { lastSeenAt: new Date(Date.now() - 8 * 86_400_000) } });
    expect((await b.client.get('/api/auth/me')).status).toBe(401);
  });

  it('suspended users lose access immediately', async () => {
    const u = await registerUser(ctx);
    await ctx.db.user.update({ where: { id: u.id }, data: { status: 'SUSPENDED' } });
    expect((await u.client.get('/api/auth/me')).status).toBe(401);
  });

  it('a user can list and revoke their other sessions', async () => {
    const u = await registerUser(ctx);
    const other = await new Client(ctx.app).init();
    await other.post('/api/auth/login', { email: u.email, password: u.password });
    const list = await u.client.get('/api/auth/sessions');
    expect(list.body.data).toHaveLength(2);
    await u.client.post('/api/auth/sessions/revoke-others');
    expect((await other.get('/api/auth/me')).status).toBe(401);
    expect((await u.client.get('/api/auth/me')).status).toBe(200);
  });
});

describe('email verification', () => {
  it('verifies with the emailed token, only once', async () => {
    const u = await registerUser(ctx, { verified: false });
    expect((await u.client.get('/api/notes')).body.error.code).toBe('EMAIL_NOT_VERIFIED');
    const token = tokenFrom(ctx.email.last(u.email)!.text, '/verify-email');
    expect((await u.client.post('/api/auth/verify-email', { token })).status).toBe(200);
    expect((await u.client.get('/api/auth/me')).body.data.emailVerified).toBe(true);
    expect((await u.client.get('/api/notes')).status).toBe(200);
    const again = await u.client.post('/api/auth/verify-email', { token });
    expect(again.status).toBe(400);
    expect(again.body.error.code).toBe('INVALID_TOKEN');
  });

  it('rejects an expired token', async () => {
    const u = await registerUser(ctx, { verified: false });
    const token = tokenFrom(ctx.email.last(u.email)!.text, '/verify-email');
    await ctx.db.emailToken.updateMany({ where: { userId: u.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await u.client.post('/api/auth/verify-email', { token })).status).toBe(400);
  });
});

describe('password reset', () => {
  it('resets the password, signs out every device and allows login with the new password', async () => {
    const u = await registerUser(ctx);
    const anon = await new Client(ctx.app).init();
    const ask = await anon.post('/api/auth/forgot-password', { email: u.email });
    expect(ask.status).toBe(200);
    const token = tokenFrom(ctx.email.last(u.email)!.text, '/reset-password');
    const reset = await anon.post('/api/auth/reset-password', { token, password: 'BrandNewPass77', confirmPassword: 'BrandNewPass77' });
    expect(reset.status).toBe(200);
    expect((await u.client.get('/api/auth/me')).status).toBe(401);
    expect((await anon.post('/api/auth/login', { email: u.email, password: u.password })).status).toBe(401);
    expect((await anon.post('/api/auth/login', { email: u.email, password: 'BrandNewPass77' })).status).toBe(200);
    expect((await anon.post('/api/auth/reset-password', { token, password: 'AnotherPass88', confirmPassword: 'AnotherPass88' })).status).toBe(400);
  });

  it('answers the same way for unknown emails (no account enumeration)', async () => {
    const anon = await new Client(ctx.app).init();
    const before = ctx.email.sent.length;
    const res = await anon.post('/api/auth/forgot-password', { email: uniqueEmail('ghost') });
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ sent: true });
    expect(ctx.email.sent.length).toBe(before);
  });

  it('changing the password requires the current one', async () => {
    const u = await registerUser(ctx);
    const wrong = await u.client.patch('/api/users/me/password', { currentPassword: 'nope', newPassword: 'NewPassword123' });
    expect(wrong.status).toBe(400);
    const ok = await u.client.patch('/api/users/me/password', { currentPassword: u.password, newPassword: 'NewPassword123' });
    expect(ok.status).toBe(200);
  });
});

describe('health', () => {
  it('reports database status without leaking configuration', async () => {
    const res = await new Client(ctx.app).get('/api/health');
    expect(res.status).toBe(200);
    expect(Object.keys(res.body).sort()).toEqual(['database', 'status', 'time']);
  });
});
