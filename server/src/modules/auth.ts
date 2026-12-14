import { Router, type Request } from 'express';
import { z } from 'zod';
import type { Ctx } from '../app.js';
import { AppError, badRequest, conflict } from '../lib/errors.js';
import { ok, param } from '../lib/http.js';
import { randomToken, sha256 } from '../lib/crypto.js';
import { burnPasswordCheck, hashPassword, passwordNeedsRehash, verifyPassword } from '../lib/password.js';
import { clearSessionCookie, createSession, currentUser, requireAuth, sessionCookieName } from '../middleware/auth.js';
import { csrfCookieName, issueCsrfToken } from '../middleware/csrf.js';
import { passwordChangedMessage, resetPasswordMessage, verifyEmailMessage } from '../services/email/templates.js';
import { audit } from '../lib/audit.js';
import { loadMe } from './users.js';

const HOUR = 3_600_000;

export const emailSchema = z.string().trim().toLowerCase().max(254).email('Enter a valid email address.');
export const passwordSchema = z
  .string()
  .min(10, 'Use at least 10 characters.')
  .max(128, 'Use at most 128 characters.')
  .regex(/[A-Za-z]/, 'Include at least one letter.')
  .regex(/\d/, 'Include at least one number.');

const registerSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Enter your full name.').max(80),
    email: emailSchema,
    universityId: z.string().min(1, 'Choose your university.'),
    facultyId: z.string().min(1, 'Choose your faculty.'),
    major: z.string().trim().min(2, 'Enter your major.').max(80),
    studentId: z
      .string()
      .trim()
      .max(30)
      .regex(/^[A-Za-z0-9-]*$/, 'Student ID can only contain letters, digits and dashes.')
      .optional()
      .transform((v) => (v ? v : undefined)),
    password: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((d) => d.password === d.confirmPassword, { path: ['confirmPassword'], message: 'Passwords do not match.' })
  .refine((d) => !d.password.toLowerCase().includes(d.email.split('@')[0] ?? '\u0000'), { path: ['password'], message: 'Do not use your email name in your password.' });

const loginSchema = z.object({ email: emailSchema, password: z.string().min(1).max(256) });
const tokenSchema = z.object({ token: z.string().min(20).max(200) });
const resetSchema = z
  .object({ token: z.string().min(20).max(200), password: passwordSchema, confirmPassword: z.string() })
  .refine((d) => d.password === d.confirmPassword, { path: ['confirmPassword'], message: 'Passwords do not match.' });

export async function issueEmailToken(ctx: Ctx, userId: string, type: 'VERIFY_EMAIL' | 'RESET_PASSWORD') {
  const token = randomToken(32);
  const ttl = type === 'VERIFY_EMAIL' ? 24 * HOUR : HOUR;
  // Only the newest token of each type is valid.
  await ctx.db.emailToken.updateMany({ where: { userId, type, usedAt: null }, data: { usedAt: new Date() } });
  await ctx.db.emailToken.create({ data: { userId, type, tokenHash: sha256(token), expiresAt: new Date(Date.now() + ttl) } });
  return token;
}

const appLink = (ctx: Ctx, route: string) => `${ctx.env.APP_URL.replace(/\/$/, '')}/#${route}`;

export async function sendVerification(ctx: Ctx, user: { id: string; email: string }, name: string) {
  const token = await issueEmailToken(ctx, user.id, 'VERIFY_EMAIL');
  await ctx.email.send(verifyEmailMessage(user.email, name, appLink(ctx, `/verify-email?token=${token}`)));
}

async function consumeToken(ctx: Ctx, token: string, type: 'VERIFY_EMAIL' | 'RESET_PASSWORD') {
  const row = await ctx.db.emailToken.findUnique({ where: { tokenHash: sha256(token) } });
  if (!row || row.type !== type || row.usedAt || row.expiresAt.getTime() < Date.now()) {
    throw new AppError(400, 'INVALID_TOKEN', 'This link is invalid or has expired. Request a new one.');
  }
  const claimed = await ctx.db.emailToken.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: new Date() } });
  if (claimed.count !== 1) throw new AppError(400, 'INVALID_TOKEN', 'This link has already been used.');
  return row;
}

export function authRouter(ctx: Ctx) {
  const { db, env, limiters } = ctx;
  const r = Router();

  r.get('/csrf', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(ok({ csrfToken: issueCsrfToken(env, res, req.cookies?.[csrfCookieName(env)]) }));
  });

  r.post('/register', limiters.register, async (req, res) => {
    const body = registerSchema.parse(req.body);
    const faculty = await db.faculty.findUnique({ where: { id: body.facultyId } });
    if (!faculty || faculty.universityId !== body.universityId) throw badRequest('Some fields are invalid.', [{ path: 'facultyId', message: 'Choose a faculty from your university.' }]);
    if (await db.user.findUnique({ where: { email: body.email } })) throw conflict('EMAIL_TAKEN', 'An account with this email already exists. Log in instead.');

    const passwordHash = await hashPassword(body.password);
    const user = await db.user.create({
      data: {
        email: body.email,
        passwordHash,
        profile: { create: { fullName: body.fullName, universityId: body.universityId, facultyId: body.facultyId, major: body.major, studentId: body.studentId } },
      },
    });
    await sendVerification(ctx, user, body.fullName);
    await createSession(db, env, req, res, user.id);
    await audit(db, req, { actorId: user.id, action: 'auth.register', entityType: 'User', entityId: user.id });
    res.status(201).json(ok(await loadMe(ctx, user.id)));
  });

  r.post('/login', limiters.login, limiters.loginAccount, async (req, res) => {
    const { email, password } = loginSchema.parse(req.body);
    const user = await db.user.findUnique({ where: { email } });
    if (!user || user.deletedAt) {
      await burnPasswordCheck(password);
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
    }
    if (!(await verifyPassword(user.passwordHash, password))) {
      await audit(db, req, { actorId: user.id, action: 'auth.login_failed', entityType: 'User', entityId: user.id });
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
    }
    if (user.status === 'SUSPENDED') throw new AppError(403, 'ACCOUNT_SUSPENDED', 'This account is suspended. Contact support.');
    if (passwordNeedsRehash(user.passwordHash)) await db.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(password) } });

    // Rotate: a fresh session id on every login (prevents session fixation).
    const old: string | undefined = req.cookies?.[sessionCookieName(env)];
    if (old) await db.session.updateMany({ where: { tokenHash: sha256(old), revokedAt: null }, data: { revokedAt: new Date() } });
    await createSession(db, env, req, res, user.id);
    await db.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    res.json(ok(await loadMe(ctx, user.id)));
  });

  r.post('/logout', async (req, res) => {
    if (req.auth) await db.session.update({ where: { id: req.auth.sessionId }, data: { revokedAt: new Date() } });
    clearSessionCookie(env, res);
    res.json(ok({ loggedOut: true }));
  });

  r.get('/me', requireAuth, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(ok(await loadMe(ctx, currentUser(req).id)));
  });

  r.post('/verify-email', limiters.tokenConsume, async (req, res) => {
    const { token } = tokenSchema.parse(req.body);
    const row = await consumeToken(ctx, token, 'VERIFY_EMAIL');
    await db.user.update({ where: { id: row.userId }, data: { emailVerifiedAt: new Date() } });
    await audit(db, req, { actorId: row.userId, action: 'auth.email_verified', entityType: 'User', entityId: row.userId });
    res.json(ok({ verified: true }));
  });

  r.post('/resend-verification', requireAuth, limiters.emailSend, async (req, res) => {
    const me = currentUser(req);
    if (me.emailVerifiedAt) return res.json(ok({ sent: false, alreadyVerified: true }));
    const profile = await db.profile.findUnique({ where: { userId: me.id } });
    await sendVerification(ctx, me, profile?.fullName ?? 'there');
    res.json(ok({ sent: true }));
  });

  r.post('/forgot-password', limiters.emailSend, async (req, res) => {
    const { email } = z.object({ email: emailSchema }).parse(req.body);
    const user = await db.user.findUnique({ where: { email } });
    if (user && !user.deletedAt && user.status === 'ACTIVE') {
      const token = await issueEmailToken(ctx, user.id, 'RESET_PASSWORD');
      await ctx.email.send(resetPasswordMessage(user.email, appLink(ctx, `/reset-password?token=${token}`)));
      await audit(db, req, { actorId: user.id, action: 'auth.password_reset_requested', entityType: 'User', entityId: user.id });
    }
    // Same answer whether or not the account exists (no account enumeration).
    res.json(ok({ sent: true }));
  });

  r.post('/reset-password', limiters.tokenConsume, async (req, res) => {
    const body = resetSchema.parse(req.body);
    const row = await consumeToken(ctx, body.token, 'RESET_PASSWORD');
    const user = await db.user.update({ where: { id: row.userId }, data: { passwordHash: await hashPassword(body.password) } });
    await db.session.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
    await db.emailToken.updateMany({ where: { userId: user.id, type: 'RESET_PASSWORD', usedAt: null }, data: { usedAt: new Date() } });
    // A completed reset proves control of the inbox.
    if (!user.emailVerifiedAt) await db.user.update({ where: { id: user.id }, data: { emailVerifiedAt: new Date() } });
    await ctx.email.send(passwordChangedMessage(user.email));
    await audit(db, req, { actorId: user.id, action: 'auth.password_reset', entityType: 'User', entityId: user.id });
    clearSessionCookie(env, res);
    res.json(ok({ reset: true }));
  });

  // ---- session management ----
  r.get('/sessions', requireAuth, async (req, res) => {
    const me = currentUser(req);
    const sessions = await db.session.findMany({
      where: { userId: me.id, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { lastSeenAt: 'desc' },
      select: { id: true, createdAt: true, lastSeenAt: true, ip: true, userAgent: true },
    });
    res.json(ok(sessions.map((s) => ({ ...s, current: s.id === req.auth!.sessionId }))));
  });

  r.delete('/sessions/:id', requireAuth, async (req, res) => {
    const me = currentUser(req);
    const result = await db.session.updateMany({ where: { id: param(req, 'id'), userId: me.id, revokedAt: null }, data: { revokedAt: new Date() } });
    if (result.count === 0) throw new AppError(404, 'NOT_FOUND', 'Session not found.');
    if (param(req, 'id') === req.auth!.sessionId) clearSessionCookie(env, res);
    res.json(ok({ revoked: true }));
  });

  r.post('/sessions/revoke-others', requireAuth, async (req: Request, res) => {
    const me = currentUser(req);
    const result = await db.session.updateMany({ where: { userId: me.id, revokedAt: null, id: { not: req.auth!.sessionId } }, data: { revokedAt: new Date() } });
    res.json(ok({ revoked: result.count }));
  });

  return r;
}
