# BombaNotes

Student notes marketplace for Indonesian university students (pilot: BINUS). Students verify their account, find notes and open educational resources for their courses, and buy premium notes or a Student Pass. Contributors upload their own notes, which admins review before they go live.

```
React (Vite) on Vercel ──/api rewrite──▶ Express API on Railway/Render ──▶ Neon PostgreSQL (Prisma)
        │                                        ├──▶ Supabase Storage (private bucket, signed URLs)
        └── uploads go straight to Supabase ◀────┤──▶ Resend (verification + reset emails)
            with a server-issued signed URL      └──▶ Duitku (checkout + signed callbacks)
```

| Part | Stack |
| --- | --- |
| Frontend (`/`) | React 18, TypeScript, Vite, Tailwind, the existing hash router |
| API (`/server`) | Node 22, Express 5, TypeScript, Zod, pino |
| Database | Neon PostgreSQL via Prisma 7 (`@prisma/adapter-pg`), migrations in `server/prisma/migrations` |
| Auth | Argon2id, DB-backed sessions in HTTP-only cookies, CSRF tokens, rate limits, email verification, password reset |
| Files | Supabase Storage, private bucket, signed upload/read URLs, server-side content checks |
| Email | Resend |
| Payments | Duitku (v2 inquiry + MD5-signed callbacks, confirmed with a status check) |

## Run it locally

Requirements: Node 20.19+ (22 recommended) and a PostgreSQL database (a free Neon branch or a local Postgres).

```bash
# 1. API
cd server
cp .env.example .env            # set DATABASE_URL and SESSION_SECRET at minimum
npm install                     # also runs `prisma generate` (postinstall)
npx prisma migrate deploy       # creates the tables
npm run db:seed                 # BINUS courses, categories, subjects (+ sample accounts if SEED_SAMPLE_DATA=true)
npm run resources:import        # checks every open-resource URL, publishes the ones that answer
npm run dev                     # http://localhost:4000

# 2. Frontend (second terminal, repo root)
npm install
npm run dev                     # http://localhost:5173 (proxies /api to :4000)
```

In development, emails are printed to the API log (`EMAIL_PROVIDER=console`) so you can click the verification link, and files are stored in `server/.storage` (`STORAGE_DRIVER=local`). Both drivers are refused when `NODE_ENV=production`.

Create an admin (never possible through the public API):

```bash
cd server && ADMIN_PASSWORD='a-long-password' npm run admin:create -- --email you@example.com --name "Your Name"
```

### Database connection problems

`npm run db:check` (in `server/`) shows what Node sees for your database host, times the connection and prints a verdict. It never prints the password.

`ETIMEDOUT` from Prisma while the port is reachable is caused by Node's 250 ms per-address connect limit on slower or dual-stack (IPv4 + IPv6) networks. The API, seed and scripts raise it to 3000 ms and try IPv4 first (`src/lib/network.ts`). Override with `NET_CONNECT_ATTEMPT_TIMEOUT_MS` if needed. The API also logs `database reachable` (or a clear error) right after it starts.

## Tests

```bash
npm test                 # frontend: 11 tests (routing guards, login, registration, marketplace states, upload validation)
cd server && npm test    # API: 75 tests against a real PostgreSQL database (TEST_DATABASE_URL)
```

The API suite rebuilds the test database from the committed migrations, then covers registration, duplicate emails, login, logout, session expiry, password reset, email verification, CSRF, role checks, ownership, premium download protection, search/filters/pagination, favorites, verified reviews, PDF/DOCX validation, MIME spoofing, oversized files, signed-URL tampering, Duitku webhooks (valid, bad signature, duplicate, wrong amount, failed, pending), subscriptions, the resource importer, moderation and dashboards. CI (`.github/workflows/ci.yml`) runs both suites and fails if `schema.prisma` and the migrations drift apart.

## Repository map

| Path | What |
| --- | --- |
| `src/lib/api.ts` | API client (same-origin `/api`, CSRF header, signed uploads with progress) |
| `src/lib/auth.tsx`, `src/App.tsx` | Session context and route guards (public / guest / auth / verified / contributor / admin) |
| `src/pages/` | Landing, auth pages, dashboards, marketplace, note detail, reader, upload, library, payments, profile, settings, admin |
| `server/src/modules/` | REST routes: auth, users, catalog, resources, notes, favorites, dashboard, admin, payments, notifications |
| `server/src/services/` | Access rules, file inspection + PDF previews, Duitku gateway, payment fulfilment, storage, email |
| `server/prisma/` | Schema, migrations, seed and reference data |
| `server/data/resources.json` | Researched open resources with licenses and attribution |
| `docs/` | Architecture audit, API reference, deployment guide, production checklist, open-resource notes, implementation report |

## Documentation

- [Architecture audit and decisions](docs/ARCHITECTURE_AUDIT.md)
- [API reference](docs/API.md)
- [Deploy the API to Google Cloud Run](docs/DEPLOY_CLOUD_RUN.md) (Dockerfile, Secret Manager, scripts)
- [Deployment guide](docs/DEPLOYMENT.md) (Neon, Supabase, Resend, Duitku, Railway or Render, Vercel)
- [Production checklist](docs/PRODUCTION_CHECKLIST.md)
- [Open educational resources](docs/OPEN_RESOURCES.md)
- [Implementation report](docs/IMPLEMENTATION_REPORT.md) (what was built, tests run, remaining configuration, known issues)
