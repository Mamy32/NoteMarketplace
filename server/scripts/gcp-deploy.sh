#!/usr/bin/env bash
# Builds server/ with its Dockerfile on Cloud Build and deploys it to Cloud Run.
#
#   cd server && PROJECT_ID=your-project-id bash scripts/gcp-deploy.sh
#
# Optional: REGION (default asia-southeast2 = Jakarta), SERVICE (default bombanotes-api).
# Public access uses --no-invoker-iam-check (works when the project's organization enforces
# domain restricted sharing, which blocks granting run.invoker to allUsers). The app does its own login.
# Run database migrations BEFORE deploying a release that changes the schema:
#   npx prisma migrate deploy
set -euo pipefail
: "${PROJECT_ID:?Set PROJECT_ID, e.g. PROJECT_ID=bombanotes-123 bash scripts/gcp-deploy.sh}"
REGION="${REGION:-asia-southeast2}"
SERVICE="${SERVICE:-bombanotes-api}"
cd "$(dirname "$0")/.."

PROJECT_NUMBER=$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')
# Cloud Run's deterministic service URL; Duitku calls ${API_PUBLIC_URL}/api/payments/webhook.
API_URL="https://${SERVICE}-${PROJECT_NUMBER}.${REGION}.run.app"

ENV_FILE=$(mktemp --suffix=.yaml)
trap 'rm -f "$ENV_FILE"' EXIT
grep -v '^API_PUBLIC_URL:' cloudrun.env.yaml > "$ENV_FILE"
printf 'API_PUBLIC_URL: "%s"\n' "$API_URL" >> "$ENV_FILE"

gcloud run deploy "$SERVICE" \
  --project "$PROJECT_ID" \
  --region "$REGION" \
  --source . \
  --no-invoker-iam-check \
  --port 8080 \
  --cpu 1 \
  --memory 1Gi \
  --cpu-boost \
  --min-instances 0 \
  --max-instances 2 \
  --timeout 120 \
  --env-vars-file "$ENV_FILE" \
  --set-secrets "DATABASE_URL=bn-database-url:latest,SESSION_SECRET=bn-session-secret:latest,RESEND_API_KEY=bn-resend-api-key:latest,SUPABASE_SERVICE_ROLE_KEY=bn-supabase-secret-key:latest,DUITKU_API_KEY=bn-duitku-api-key:latest"

URL=$(gcloud run services describe "$SERVICE" --project "$PROJECT_ID" --region "$REGION" --format='value(status.url)')
echo
echo "Service URL: $URL"
echo "Health:      $(curl -s "$API_URL/api/health" || echo 'no answer yet')"
echo
echo "Next: put this host in vercel.json (replace REPLACE-WITH-YOUR-API-HOST):"
echo "      ${API_URL#https://}"
