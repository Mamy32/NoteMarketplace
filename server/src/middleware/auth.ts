import type { CookieOptions, NextFunction, Request, RequestHandler, Response } from 'express';
import type { Env } from '../config/env.js';
import { AppError, forbidden, unauthorized } from '../lib/errors.js';
import { randomToken, sha256 } from '../lib/crypto.js';
import type { Db } from '../lib/prisma.js';
import type { Role } from '../generated/prisma/client.js';

const DAY = 86_400_000;
const TOUCH_INTERVAL_MS = 5 * 60_000;

export const sessionCookieName = (env: Pick<Env, 'COOKIE_SECURE'>) => (env.COOKIE_SECURE ? '__Host-bn_session' : 'bn_session');

export function sessionCookieOptions(env: Pick<Env, 'COOKIE_SECURE' | 'SESSION_TTL_DAYS'>): CookieOptions {
  return { httpOnly: true, secure: env.COOKIE_SECURE, sameSite: 'lax', path: '/', maxAge: env.SESSION_TTL_DAYS * DAY };
}

export async function createSession(db: Db, env: Env, req: Request, res: Response, userId: string) {
  const token = randomToken(32);
  const session = await db.session.create({
    data: {
      userId,
      tokenHash: sha256(token),
      expiresAt: new Date(Date.now() + env.SESSION_TTL_DAYS * DAY),
      ip: req.ip ?? null,
      userAgent: req.get('user-agent')?.slice(0, 300) ?? null,
    },
  });
  res.cookie(sessionCookieName(env), token, sessionCookieOptions(env));
  return session;
}

export function clearSessionCookie(env: Env, res: Response) {
  const { maxAge: _m, ...opts } = sessionCookieOptions(env);
  res.clearCookie(sessionCookieName(env), opts);
}

/** Reads the session cookie (if any) and attaches req.auth. Never throws for anonymous requests. */
export function loadSession(db: Db, env: Env): RequestHandler {
  return async (req, res, next) => {
    const token: string | undefined = req.cookies?.[sessionCookieName(env)];
    if (!token) return next();
    const session = await db.session.findUnique({
      where: { tokenHash: sha256(token) },
      include: { user: { select: { id: true, email: true, role: true, status: true, emailVerifiedAt: true, deletedAt: true } } },
    });
    const now = Date.now();
    const idleLimit = env.SESSION_IDLE_DAYS * DAY;
    const valid =
      session &&
      !session.revokedAt &&
      session.expiresAt.getTime() > now &&
      now - session.lastSeenAt.getTime() < idleLimit &&
      session.user.status === 'ACTIVE' &&
      !session.user.deletedAt;
    if (!valid) {
      if (session && !session.revokedAt) await db.session.update({ where: { id: session.id }, data: { revokedAt: new Date() } }).catch(() => undefined);
      clearSessionCookie(env, res);
      return next();
    }
    if (now - session.lastSeenAt.getTime() > TOUCH_INTERVAL_MS) {
      await db.session.update({ where: { id: session.id }, data: { lastSeenAt: new Date() } });
    }
    const { deletedAt: _d, ...user } = session.user;
    req.auth = { user, sessionId: session.id };
    next();
  };
}

export const requireAuth: RequestHandler = (req, _res, next) => (req.auth ? next() : next(unauthorized()));

export const requireVerified: RequestHandler = (req, _res, next) => {
  if (!req.auth) return next(unauthorized());
  if (!req.auth.user.emailVerifiedAt) return next(new AppError(403, 'EMAIL_NOT_VERIFIED', 'Verify your email address to continue.'));
  next();
};

/** Role check uses the role loaded from the database on every request, never anything sent by the client. */
export const requireRole =
  (...roles: Role[]): RequestHandler =>
  (req: Request, _res: Response, next: NextFunction) => {
    if (!req.auth) return next(unauthorized());
    if (!roles.includes(req.auth.user.role)) return next(forbidden());
    next();
  };

export const currentUser = (req: Request) => {
  if (!req.auth) throw unauthorized();
  return req.auth.user;
};
