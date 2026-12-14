# Implementation report (7 Dec 2026)

## Phase status

| Phase | Status | Main files |
| --- | --- | --- |
| 1 Audit | Done | `docs/ARCHITECTURE_AUDIT.md` |
| 2 Foundation | Done | `server/src/app.ts`, `config/env.ts` (validated env, fails fast in production), `lib/errors.ts`, `lib/logger.ts` (pino, secrets redacted) |
| 3 Authentication | Done | `modules/auth.ts`, `middleware/auth.ts`, `middleware/csrf.ts`, `middleware/rateLimit.ts`, `lib/password.ts` |
| 4 Database, users, roles | Done | `prisma/schema.prisma` (29 models), `modules/users.ts`, `modules/catalog.ts`, `prisma/seed.ts`, `scripts/create-admin.ts` |
| 5 Marketplace | Done | `modules/notes.ts` (parameterised full-text search, filters, sorting, pagination), `modules/favorites.ts`, reviews |
| 6 File storage | Done (Supabase adapter untested against a live project) | `services/storage/*`, `services/files.ts`, `scripts/setup-storage.ts`, `modules/devStorage.ts` (dev only) |
| 7 Dashboards | Done | `modules/dashboard.ts`, `src/pages/Dashboard.tsx`, `ContributorDashboard.tsx`, `admin/AdminDashboard.tsx` |
| 8 Educational content | Done for 21 resources; 5 subjects still empty | `data/resources.json`, `scripts/import-resources.ts`, `docs/OPEN_RESOURCES.md` |
| 9 Moderation | Done | `modules/admin.ts`, `src/pages/admin/AdminNoteReview.tsx`, reports, audit log |
| 10 Payments | Built and tested against a fake Duitku; needs sandbox credentials | `services/payments/duitku.ts`, `services/payments/fulfillment.ts`, `modules/payments.ts`, `src/pages/Checkout.tsx`, `Success.tsx` |
| 11 Testing | Done | `server/tests/*` (62), `src/test/app.test.tsx` (11), `e2e/smoke.py` (12 steps) |
| 12 Deployment | Config + docs ready; nothing deployed | `server/railway.json`, `render.yaml`, `vercel.json`, `.github/workflows/ci.yml`, `docs/DEPLOYMENT.md` |

## Database migrations

- `server/prisma/migrations/20261207000000_init/migration.sql` creates all tables, enums, indexes and foreign keys.

## Tests executed and results

| Suite | Environment | Result |
| --- | --- | --- |
| API (`cd server && npm test`) | Node 22, PostgreSQL 16, schema built from the committed migration | **62 / 62 passed** |
| Frontend (`npm test`) | Vitest + Testing Library, jsdom, mocked API | **11 / 11 passed** |
| Type checks | `tsc --noEmit` frontend and API (incl. scripts and tests) | **clean** |
| Production builds | `npm run build` (frontend) and `server: npm run build` | **succeeded** |
| Browser end-to-end (`e2e/smoke.py`) | Chrome, real API + Vite dev server + PostgreSQL | **12 / 12 steps passed**: landing, guard redirect, register, email verification, contributor PDF upload, admin approval, search + download, verified review, favorites, resources, honest "payments not configured" state, mobile layout with no horizontal overflow |

Two real bugs were found and fixed by these runs: a logout redirect loop caused by stale route props, and the email rate limit being shared with link verification (which would also have locked out whole campus networks behind one IP).

## Not verified here (needs your credentials or deployment)

- **Duitku**: tested against a fake that checks signatures exactly as documented, not against Duitku's sandbox. Run the sandbox steps in `docs/DEPLOYMENT.md` §6 before going live.
- **Supabase Storage**: the adapter follows `supabase-js` (signed upload with form-data, signed read URLs with `download` names). Tests use a local adapter with the same contract. Verify one real upload after `npm run storage:setup`.
- **Resend**: not called (no key). Development prints emails to the log.
- **Migration drift**: the migration SQL was generated from `schema.prisma` with Prisma's own schema parser, applied to PostgreSQL 16 and exercised by every test, but Prisma's `migrate diff` could not run in this sandbox. CI runs `npm run db:check-drift`; run it once locally too.
- **Vercel rewrite + cookies in production**: configured, not deployed.

## Remaining configuration

1. Fill the API variables listed in `docs/DEPLOYMENT.md` (Neon, Supabase, Resend, session secret, URLs).
2. Replace `REPLACE-WITH-YOUR-API-HOST` in `vercel.json`. **Do not push the frontend to the Vercel-connected branch before the API is live and this is set**: the new frontend requires the API, so the current demo site would show login errors.
3. Seed, import resources, create the admin (commands in the deployment guide).
4. Duitku sandbox credentials, then production.
5. Delete the obsolete prototype files listed in the production checklist (they were emptied because files could not be deleted from here).

## Known limitations and follow-ups

- Creator earnings are recorded per premium sale (price minus the platform fee). Payouts are manual, and Student Pass revenue is not yet shared with creators; define the pool rule before promising it.
- The Student Pass does not auto-renew (Duitku payments are one-off). Students renew from the Pass page; early renewal extends the paid-through date.
- Previews are generated for PDFs only (first 1–3 pages, watermarked; notes of 1–2 pages get no preview). DOCX/PPTX notes show metadata only.
- Rate limits are in memory, correct for one API instance. Add a shared store before scaling out.
- Search computes the text vector per query. That is fine for thousands of notes; add an expression GIN index via a raw SQL migration when the catalog grows.
- BINUS faculty names in `prisma/reference-data.ts` should be checked by an admin; course codes come from the prototype, which checked them against curriculum.binus.ac.id.
- The prototype's 20 localStorage flow tests were replaced, since the store they tested no longer exists.
- Five subjects (OOP, Software Engineering, Machine Learning, Operating Systems, HCI) have no verified open resource yet and show an empty state.
