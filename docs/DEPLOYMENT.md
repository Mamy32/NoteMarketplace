# Deployment guide

Order: database → storage → email → API → frontend → payments. Keep sandbox/test credentials and production credentials in separate environments; never put any of them in Git or in `VITE_*` variables.

## 1. Neon PostgreSQL

1. Create a project (region close to your users, e.g. AWS Singapore).
2. Copy two connection strings from **Connect**:
   - **Pooled** (host contains `-pooler`) → `DATABASE_URL` (used by the running API).
   - **Direct** → `DIRECT_DATABASE_URL` (used by `prisma migrate deploy`; migrations need a direct connection).
3. Optional: create a `dev` branch in Neon for local development and previews.

Connection pooling: the API keeps a small `pg` pool (10 connections). With Neon's pooler that is safe for several API instances. If you ever see prepared-statement errors through the pooler, point `DATABASE_URL` at the direct host instead (fine for one or two long-running instances).

## 2. Supabase Storage

1. Create a Supabase project. You only use Storage; the database stays on Neon.
2. Project Settings → API: copy the **Project URL** (`SUPABASE_URL`) and the **service_role** key (`SUPABASE_SERVICE_ROLE_KEY`). The service-role key bypasses all policies: it must only ever be set on the API server.
3. Create the private bucket with limits:
   ```bash
   cd server
   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... npm run storage:setup
   ```
   This creates `note-files` as **private**, max `MAX_UPLOAD_MB`, PDF/DOCX/PPTX only. Do not make it public.

## 3. Resend

1. Add and verify your sending domain (DNS records) in Resend.
2. Create an API key → `RESEND_API_KEY`.
3. `EMAIL_FROM="BombaNotes <no-reply@your-verified-domain>"`. Sending from an unverified domain fails, and the API will report it.

## 4. API on Railway (recommended) or Render

### Railway

1. New project → Deploy from GitHub repo → choose this repository.
2. Service settings → **Root Directory**: `server`. Railway reads `server/railway.json`: build `npm ci && npm run build`, **pre-deploy** `npm run db:deploy` (applies migrations before each release), start `npm start`, health check `/api/health`.
3. Variables (Settings → Variables):

| Variable | Value |
| --- | --- |
| `NODE_ENV` | `production` |
| `DATABASE_URL` / `DIRECT_DATABASE_URL` | from Neon |
| `SESSION_SECRET` | 48+ random characters: `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"` |
| `APP_URL` | `https://<your-app>.vercel.app` (or custom domain) |
| `API_PUBLIC_URL` | `https://<service>.up.railway.app` (used for the Duitku callback URL) |
| `CORS_ORIGINS` | `https://<your-app>.vercel.app` (comma-separate extra domains) |
| `TRUST_PROXY` | `2` (Vercel edge + Railway edge) |
| `EMAIL_PROVIDER` / `RESEND_API_KEY` / `EMAIL_FROM` | `resend` / key / sender |
| `STORAGE_DRIVER` / `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` / `SUPABASE_BUCKET` | `supabase` / … / … / `note-files` |
| `MAX_UPLOAD_MB` | `25` |
| `DUITKU_MERCHANT_CODE` / `DUITKU_API_KEY` / `DUITKU_ENV` | leave empty until step 6 |

The API refuses to start in production if email or storage are misconfigured, so a broken deploy fails loudly instead of silently.

4. Settings → Networking → Generate domain. Check `https://<service>.up.railway.app/api/health` returns `{"status":"ok","database":"ok"}`.
5. One-off setup (Railway CLI `railway run …` or the service shell):
   ```bash
   npm run db:seed                       # reference data only (SEED_SAMPLE_DATA must stay false)
   npm run resources:import              # live-checks each resource URL, publishes the ones that answer
   ADMIN_PASSWORD='…' npm run admin:create -- --email you@example.com --name "Your Name"
   ```

### Render (alternative)

`render.yaml` describes the same service (root `server`, build, `preDeployCommand: npm run db:deploy`, health check). Pre-deploy commands need a paid instance; on the free tier change the build command to `npm ci && npm run build && npm run db:deploy`. Free instances sleep, which delays the first request and Duitku callbacks; use a paid instance for payments.

## 5. Frontend on Vercel

1. Edit `vercel.json` and replace `REPLACE-WITH-YOUR-API-HOST` with the API host (e.g. `bombanotes-api.up.railway.app`). This rewrite is what keeps cookies first-party; do not call the API host directly from the browser.
2. The existing Vercel project keeps the repository root as its root directory. Framework: Vite. Build: `npm run build`. Output: `dist`.
3. Optional variable: `VITE_MAX_UPLOAD_MB=25` (must match the API).
4. Deploy, then open the site: register, open the verification email, log in.

`vercel.json` also sets security headers and a Content-Security-Policy that allows Google Fonts and `*.supabase.co` (uploads and PDF viewing). If you move storage elsewhere, update `connect-src` and `frame-src`.

## 6. Duitku payments

1. Register a merchant at Duitku and create a project. Start with **sandbox** credentials.
2. Set `DUITKU_MERCHANT_CODE`, `DUITKU_API_KEY`, `DUITKU_ENV=sandbox` on the API and redeploy.
3. The API sends `callbackUrl = API_PUBLIC_URL/api/payments/webhook` and `returnUrl = APP_URL/#/payment/return` with every transaction (override with `DUITKU_CALLBACK_URL` / `DUITKU_RETURN_URL`). The callback must be the **direct API URL**, publicly reachable.
4. Test in sandbox: buy a premium note and a Student Pass with a sandbox method, confirm the payment shows `PAID`, the note downloads, and `PaymentWebhookEvent` has one processed row.
5. Switch to `DUITKU_ENV=production` with production credentials only after sandbox tests pass.

Signature formulas implemented (checked against docs.duitku.com/api/id): inquiry `MD5(merchantCode + merchantOrderId + paymentAmount + apiKey)`, callback `MD5(merchantCode + amount + merchantOrderId + apiKey)`, status `MD5(merchantCode + merchantOrderId + apiKey)`, payment methods `SHA256(merchantCode + amount + datetime + apiKey)`. If Duitku issues your project a different signature scheme, update `server/src/services/payments/duitku.ts` and its tests.

## Migrations

- Change `server/prisma/schema.prisma`, then locally: `npx prisma migrate dev --name <change>` (creates a new SQL migration).
- Commit the migration folder. Production applies it in the pre-deploy step with `prisma migrate deploy`, which never resets data.
- `npm run db:check-drift` (also in CI) fails if the schema and the migrations disagree.
- Never run `prisma migrate reset` or `db push` against production.
