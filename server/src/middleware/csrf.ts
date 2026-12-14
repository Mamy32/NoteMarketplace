import type { RequestHandler, Response } from 'express';
import type { Env } from '../config/env.js';
import { AppError } from '../lib/errors.js';
import { hmacSha256, randomToken, safeEqual } from '../lib/crypto.js';

/**
 * CSRF defence for cookie-authenticated requests:
 *  1. Origin/Referer must match an allowed origin on state-changing requests (when the browser sends one).
 *  2. Signed double-submit token: the `bn_csrf` cookie must equal the X-CSRF-Token header and carry a valid HMAC.
 * Exempt: safe methods, the payment provider webhook (server-to-server, signature-verified)
 * and dev-only signed storage URLs.
 */
export const csrfCookieName = (env: Pick<Env, 'COOKIE_SECURE'>) => (env.COOKIE_SECURE ? '__Host-bn_csrf' : 'bn_csrf');
const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);
const EXEMPT = [/^\/api\/payments\/webhook$/, /^\/api\/dev-storage\//];

export function issueCsrfToken(env: Env, res: Response, existing?: string): string {
  if (existing && isValidToken(env, existing)) return existing;
  const raw = randomToken(24);
  const token = `${raw}.${hmacSha256(env.SESSION_SECRET, raw)}`;
  res.cookie(csrfCookieName(env), token, { httpOnly: false, secure: env.COOKIE_SECURE, sameSite: 'lax', path: '/' });
  return token;
}

function isValidToken(env: Env, token: string) {
  const [raw, sig] = token.split('.');
  return Boolean(raw && sig && safeEqual(hmacSha256(env.SESSION_SECRET, raw), sig));
}

export function csrfProtection(env: Env): RequestHandler {
  const allowed = new Set(env.CORS_ORIGINS.map((o) => o.toLowerCase()));
  return (req, _res, next) => {
    const fullPath = req.originalUrl.split('?')[0] ?? '';
    if (SAFE.has(req.method) || EXEMPT.some((r) => r.test(fullPath))) return next();

    const origin = req.get('origin') ?? (req.get('referer') ? safeOrigin(req.get('referer')!) : undefined);
    if (origin && !allowed.has(origin.toLowerCase()) && origin !== `${req.protocol}://${req.get('host')}`) {
      return next(new AppError(403, 'BAD_ORIGIN', 'Request origin is not allowed.'));
    }
    const cookie: string | undefined = req.cookies?.[csrfCookieName(env)];
    const header = req.get('x-csrf-token');
    if (!cookie || !header || !safeEqual(cookie, header) || !isValidToken(env, cookie)) {
      return next(new AppError(403, 'CSRF_FAILED', 'Security token missing or expired. Refresh the page and try again.'));
    }
    next();
  };
}

function safeOrigin(url: string) {
  try {
    return new URL(url).origin;
  } catch {
    return undefined;
  }
}
