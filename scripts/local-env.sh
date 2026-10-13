#!/usr/bin/env bash
# Erzeugt .env.local aus dem laufenden lokalen Supabase (nur lokale Entwicklungsschlüssel).
set -euo pipefail
eval "$(pnpm exec supabase status -o env 2>/dev/null | grep -E '^(API_URL|PUBLISHABLE_KEY|SECRET_KEY|DB_URL)=')"
mode="${1:-demo}"
cat > .env.local <<ENV
APP_MODE=${mode}
APP_BASE_URL=http://localhost:3000
NEXT_PUBLIC_SUPABASE_URL=${API_URL}
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=${PUBLISHABLE_KEY}
SUPABASE_SECRET_KEY=${SECRET_KEY}
ASSISTANT_PROVIDER=mock
SEED_STAFF_PASSWORD=kraftwerk-demo-2026
# nur für DB-Tests (lokal)
SUPABASE_DB_URL=${DB_URL}
ENV
echo ".env.local geschrieben (APP_MODE=${mode})."
