#!/usr/bin/env bash
# Stores the API's secrets in Google Secret Manager and lets Cloud Run read them.
# Values are read from server/.env and piped straight into gcloud: nothing is printed.
#
#   cd server && PROJECT_ID=your-project-id bash scripts/gcp-secrets.sh
#
# Re-running adds a new version of each secret (Cloud Run uses :latest on the next deploy).
# SESSION_SECRET is generated fresh for production once and then kept.
set -euo pipefail
: "${PROJECT_ID:?Set PROJECT_ID, e.g. PROJECT_ID=bombanotes-123 bash scripts/gcp-secrets.sh}"
cd "$(dirname "$0")/.."
[ -f .env ] || { echo "server/.env not found"; exit 1; }

# Prints one value from .env to stdout (only ever piped into gcloud).
val() { node -e "require('dotenv').config({quiet:true}); const v=process.env[process.argv[1]]; if(!v) process.exit(3); process.stdout.write(v)" "$1"; }

# Creates the secret or adds a new version; the value comes from stdin.
put() {
  local name="$1"
  if gcloud secrets describe "$name" --project "$PROJECT_ID" >/dev/null 2>&1; then
    gcloud secrets versions add "$name" --project "$PROJECT_ID" --data-file=- >/dev/null
  else
    gcloud secrets create "$name" --project "$PROJECT_ID" --replication-policy=automatic --data-file=- >/dev/null
  fi
  echo "  stored   $name"
}

echo "Secrets for project $PROJECT_ID:"
for pair in \
  DATABASE_URL:bn-database-url \
  DIRECT_DATABASE_URL:bn-direct-database-url \
  RESEND_API_KEY:bn-resend-api-key \
  SUPABASE_SERVICE_ROLE_KEY:bn-supabase-secret-key \
  DUITKU_API_KEY:bn-duitku-api-key; do
  key=${pair%%:*}
  name=${pair#*:}
  if v=$(val "$key"); then
    printf '%s' "$v" | put "$name"
  else
    echo "  skipped  $name ($key is empty in .env)"
  fi
done
unset v

if gcloud secrets describe bn-session-secret --project "$PROJECT_ID" >/dev/null 2>&1; then
  echo "  kept     bn-session-secret (already exists)"
else
  node -e "process.stdout.write(require('crypto').randomBytes(48).toString('base64url'))" | put bn-session-secret
fi

PROJECT_NUMBER=$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')
RUNTIME_SA="${PROJECT_NUMBER}-compute@developer.gserviceaccount.com"
echo "Granting $RUNTIME_SA read access:"
for name in bn-database-url bn-direct-database-url bn-resend-api-key bn-supabase-secret-key bn-duitku-api-key bn-session-secret; do
  if gcloud secrets add-iam-policy-binding "$name" --project "$PROJECT_ID" \
      --member "serviceAccount:${RUNTIME_SA}" --role roles/secretmanager.secretAccessor >/dev/null 2>&1; then
    echo "  granted  $name"
  else
    echo "  -        $name (not created)"
  fi
done
echo "Done."
