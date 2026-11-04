#!/usr/bin/env bash
# Erzeugt .env.local aus dem laufenden lokalen Supabase (nur lokale Entwicklungsschlüssel).
set -euo pipefail
eval "$(pnpm exec supabase status -o env 2>/dev/null | grep -E '^(API_URL|PUBLISHABLE_KEY|SECRET_KEY|DB_URL)=')"
mode="${1:-demo}"
# Lokale Zufallsschlüssel bleiben über Neuerzeugungen erhalten (sonst wären gespeicherte Tokens unlesbar)
keep() { [[ -f .env.local ]] && grep -E "^$1=" .env.local | head -1 | cut -d= -f2- || true; }
ENC_KEY="$(keep APP_ENCRYPTION_KEY)"; ENC_KEY="${ENC_KEY:-$(openssl rand -base64 32)}"
CRON="$(keep CRON_SECRET)"; CRON="${CRON:-$(openssl rand -hex 32)}"
cat > .env.local <<ENV
APP_MODE=${mode}
APP_BASE_URL=http://localhost:3000
NEXT_PUBLIC_SUPABASE_URL=${API_URL}
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=${PUBLISHABLE_KEY}
SUPABASE_SECRET_KEY=${SECRET_KEY}
ASSISTANT_PROVIDER=mock
APP_ENCRYPTION_KEY=${ENC_KEY}
CRON_SECRET=${CRON}
CHATWOOT_BASE_URL=http://localhost:3100
SEED_STAFF_PASSWORD=tresen-demo-2026
# nur für DB-Tests (lokal)
SUPABASE_DB_URL=${DB_URL}
ENV
echo ".env.local geschrieben (APP_MODE=${mode})."
