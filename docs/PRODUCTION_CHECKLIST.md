# Production checklist

## Before the first deploy
- [ ] `.env` files are not committed (`git ls-files | grep -i env` shows only `.env.example`).
- [ ] Obsolete prototype files deleted: `git rm src/components/Doc.tsx src/components/SellNav.tsx src/data/*.ts src/store/store.ts src/lib/download.ts src/lib/search.ts src/pages/SellDone.tsx`.
- [ ] Neon pooled + direct URLs set; `npm run db:deploy` succeeded.
- [ ] `SESSION_SECRET` is 48+ random characters and different per environment.
- [ ] `NODE_ENV=production`, `COOKIE_SECURE` not set to false, `TRUST_PROXY=2`.
- [ ] `CORS_ORIGINS` lists only your real frontend domains.
- [ ] Supabase bucket created with `npm run storage:setup` and is **private**.
- [ ] Resend domain verified; a test verification email arrives (check spam).
- [ ] `vercel.json` rewrite points at the API host.

## After deploy
- [ ] `/api/health` returns `ok`.
- [ ] Reference data seeded; `SEED_SAMPLE_DATA` is false; no `@bombanotes.test` accounts exist.
- [ ] `npm run resources:import` run; review any `BROKEN` / `UNVERIFIED` lines.
- [ ] Admin account created with `npm run admin:create`; sign in and review **Admin → Catalog** (faculty names, course list).
- [ ] End-to-end: register → verify → become contributor → upload PDF → admin approves → another account finds, previews and downloads it.
- [ ] Response headers: `Set-Cookie: __Host-bn_session=…; HttpOnly; Secure; SameSite=Lax`; API responses have `Cache-Control: no-store`.

## Payments (before taking real money)
- [ ] Sandbox purchase and Student Pass both reach `PAID` and grant access only after the callback.
- [ ] A tampered callback (wrong signature or amount) is rejected (see `server/tests/payments.test.ts` for the cases).
- [ ] Production Duitku credentials set only in the production environment.
- [ ] Refund process defined for `DUPLICATE_PURCHASE_REFUND_REQUIRED` payments (shown in Admin → Payments).
- [ ] Payout process for creator earnings defined (earnings are recorded per sale; payouts are not automated).

## Operations
- [ ] Neon point-in-time restore enabled; test a restore once.
- [ ] Log drain or alerting on 5xx errors (Railway/Render logs are JSON from pino).
- [ ] Schedule `npm run resources:recheck` weekly (Railway cron service or GitHub Action) so dead links disappear.
- [ ] Rate limits are in-memory: if you run more than one API instance, add a shared store (Redis) in `server/src/middleware/rateLimit.ts`.
- [ ] Privacy policy and terms (contributor rights, copyright reports, refunds) published before launch.
