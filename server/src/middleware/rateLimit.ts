import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import type { Request } from 'express';

/**
 * In-memory rate limits (correct for a single API instance).
 * If you scale to several instances, plug a shared store (e.g. Redis) into each limiter.
 */
const message = (msg: string) => ({ error: { code: 'RATE_LIMITED', message: msg } });
const ipKey = (req: Request) => ipKeyGenerator(req.ip ?? '0.0.0.0');

export function createLimiters(enabled: boolean) {
  const make = (windowMs: number, limit: number, msg: string, key?: (req: Request) => string) =>
    rateLimit({ windowMs, limit, standardHeaders: 'draft-8', legacyHeaders: false, skip: () => !enabled, message: message(msg), keyGenerator: key ?? ipKey });

  return {
    global: make(15 * 60_000, 600, 'Too many requests. Slow down and try again shortly.'),
    login: make(15 * 60_000, 10, 'Too many login attempts. Try again in 15 minutes.', (req) => `${ipKey(req)}|${String(req.body?.email ?? '').toLowerCase()}`),
    // Keyed on the account only, so it holds even if the client IP is spoofed or rotated
    // (e.g. someone calling the Cloud Run URL directly with a forged X-Forwarded-For).
    loginAccount: make(60 * 60_000, 30, 'Too many login attempts for this account. Try again in an hour.', (req) => `account|${String(req.body?.email ?? '').trim().toLowerCase()}`),
    // Campus networks put many students behind one IP, so per-IP limits are generous
    // and the strict limits are keyed per account / email address.
    register: make(60 * 60_000, 60, 'Too many sign-ups from this network. Try again later.'),
    emailSend: make(60 * 60_000, 5, 'Too many email requests. Try again later.', (req) => `${req.auth?.user.id ?? String(req.body?.email ?? '').toLowerCase()}|${ipKey(req)}`),
    tokenConsume: make(15 * 60_000, 30, 'Too many attempts. Try again in a few minutes.'),
    upload: make(60 * 60_000, 30, 'Too many uploads. Try again later.'),
    checkout: make(15 * 60_000, 20, 'Too many checkout attempts. Try again later.'),
  };
}
export type Limiters = ReturnType<typeof createLimiters>;
