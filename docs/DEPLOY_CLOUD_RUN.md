# Deploy the API to Google Cloud Run

The API (`server/`) runs on Cloud Run in **Jakarta (`asia-southeast2`)**. It is built from `server/Dockerfile` by Cloud Build, its secrets live in Secret Manager, and the React app on Vercel reaches it through the existing `/api` rewrite, so login cookies stay first-party.

```
Browser -> Vercel (note-marketplace.vercel.app) --/api rewrite--> Cloud Run (bombanotes-api) -> Neon / Supabase / Resend / Duitku
```

## Before you start

- A Google Cloud project with billing turned on (a card is required, even for the free tier).
- The `gcloud` CLI installed and logged in: `gcloud auth login`.
- `server/.env` filled in and working locally (`npm run db:check` passes).
- **Production database:** the Neon database you use locally contains the sample accounts (`*@bombanotes.test`) if you ran the sample seed. Before going live, either suspend them in **Admin → Users**, or point production at a separate Neon branch (then put that branch's URLs in `server/.env` before step 2, and run `npx prisma migrate deploy` and `npm run db:seed` against it).

## 1. One-time project setup

```bash
PROJECT_ID=your-project-id
gcloud config set project $PROJECT_ID
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com secretmanager.googleapis.com

# Cloud Build (source deploys) runs as the Compute Engine default service account and needs this role:
PROJECT_NUMBER=$(gcloud projects describe $PROJECT_ID --format='value(projectNumber)')
gcloud projects add-iam-policy-binding $PROJECT_ID \
  --member=serviceAccount:${PROJECT_NUMBER}-compute@developer.gserviceaccount.com \
  --role=roles/run.builder
```

The role can take a couple of minutes to take effect.

## 2. Store the secrets

```bash
cd server
PROJECT_ID=$PROJECT_ID bash scripts/gcp-secrets.sh
```

This reads `server/.env` and stores, without printing them:

| Secret | From |
| --- | --- |
| `bn-database-url` | `DATABASE_URL` (pooled Neon URL) |
| `bn-direct-database-url` | `DIRECT_DATABASE_URL` (for one-off jobs) |
| `bn-resend-api-key` | `RESEND_API_KEY` |
| `bn-supabase-secret-key` | `SUPABASE_SERVICE_ROLE_KEY` |
| `bn-duitku-api-key` | `DUITKU_API_KEY` |
| `bn-session-secret` | **newly generated** for production (never your dev secret); kept on re-runs |

It also lets the Cloud Run service account read them. Run it again whenever a key changes, then redeploy.

## 3. Check the non-secret settings

`server/cloudrun.env.yaml` holds the public settings: site URL, CORS origin, `TRUST_PROXY=2`, email sender, Supabase URL and bucket, Duitku merchant code and environment. Edit it if anything differs. `API_PUBLIC_URL` is filled in by the deploy script.

## 4. Migrations (only when the schema changed)

```bash
npx prisma migrate deploy      # from server/, uses DIRECT_DATABASE_URL in .env
```

Run this **before** deploying a release that adds migrations. The database you already migrated locally needs nothing.

## 5. Deploy

```bash
PROJECT_ID=$PROJECT_ID bash scripts/gcp-deploy.sh
```

The first run asks to create the `cloud-run-source-deploy` Artifact Registry repository. Answer `Y`. The build takes a few minutes. The script prints the service URL, the health check result and the host to put in `vercel.json`.

Service settings (in the script): 1 vCPU, 1 GiB memory (PDF previews of 25 MB files), 0 to 2 instances, startup CPU boost, 120 s request timeout, public via `--no-invoker-iam-check` (works even when your Google Cloud organization blocks `allUsers`), because the app does its own login.

## 6. Connect the website

1. In `vercel.json`, replace `REPLACE-WITH-YOUR-API-HOST` with the host the script printed, for example `bombanotes-api-123456789012.asia-southeast2.run.app`.
2. Commit and push to the branch Vercel deploys. `/api/*` on the website now reaches Cloud Run. The `/api` rule in `vercel.json` also stops Vercel caching API responses.

## 7. Check it works

- `https://note-marketplace.vercel.app/api/health` shows `"database":"ok"`.
- Register, verify the email (Resend), log in, upload a PDF, approve it as admin.
- **Client IP check:** log in as admin and open `https://note-marketplace.vercel.app/api/admin/debug/client-ip`. `ip` must be **your own public IP** (search "what is my IP"). If it shows another address, `TRUST_PROXY` is wrong for this path: send the JSON to whoever maintains the API.
- Make a Duitku **sandbox** payment. Duitku calls `API_PUBLIC_URL/api/payments/webhook` (sent with each payment) and the purchase appears in the Library.

## Day-to-day

| Task | How |
| --- | --- |
| Deploy a new version | `PROJECT_ID=... bash scripts/gcp-deploy.sh` (from `server/`) |
| Change a secret | update `server/.env`, re-run `gcp-secrets.sh`, then redeploy |
| Logs | Cloud Console → Cloud Run → `bombanotes-api` → Logs (errors show as severity ERROR) |
| Roll back | Cloud Console → Cloud Run → `bombanotes-api` → Revisions → send traffic to the previous one |
| Create an admin for a separate production DB | `DATABASE_URL='<prod url>' ADMIN_PASSWORD='...' npm run admin:create -- --email ... --name "..."` from `server/` |

## Good to know

- **Cold starts:** with 0 minimum instances, the first request after a quiet period waits for the container to start (a few seconds). `--min-instances 1` removes that but bills idle time.
- **Rate limits are per instance** (in memory). With at most 2 instances this is fine for launch; a shared store (Redis) is the next step if you scale out.
- **The `run.app` URL is public.** Requests that skip Vercel can forge `X-Forwarded-For`, so per-IP limits can be dodged there. Login is also limited per account (30 tries per hour), which holds no matter what IP is claimed.
- **Regions:** the API is in Jakarta, the database in Neon Sydney and file storage in Supabase Mumbai. Every query crosses to Sydney.
