#!/usr/bin/env bash
# Lokales Gesamtsetup: Supabase (Docker) + Chatwoot CE (Docker) + Hinweise für die App.
#
#   scripts/dev-up.sh          startet Supabase und Chatwoot
#   scripts/dev-up.sh down     stoppt Chatwoot (Supabase: pnpm db:stop)
#
# Lokale Zugangsdaten werden beim ersten Start zufällig erzeugt (deploy/.env*, gitignored).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEPLOY="$ROOT/deploy"
COMPOSE=(docker compose --project-name tresen-local --project-directory "$DEPLOY" -f "$DEPLOY/docker-compose.yml" -f "$DEPLOY/docker-compose.local.yml")

rand() { openssl rand -hex "${1:-32}"; }

ensure_env() {
  local file="$1"
  shift
  if [[ ! -f "$file" ]]; then
    printf '%s\n' "$@" >"$file"
    chmod 600 "$file"
    echo "→ $file angelegt (lokale Zufallswerte)"
  fi
}

if [[ "${1:-}" == "down" ]]; then
  "${COMPOSE[@]}" down
  exit 0
fi

command -v docker >/dev/null || { echo "Docker fehlt"; exit 1; }

ensure_env "$DEPLOY/.env" \
  "APP_DOMAIN=localhost" \
  "CHATWOOT_DOMAIN=localhost:3100" \
  "ACME_EMAIL=dev@example.invalid" \
  "POSTGRES_PASSWORD=$(rand 24)" \
  "REDIS_PASSWORD=$(rand 24)" \
  "CRON_SECRET=$(rand 32)"
ensure_env "$DEPLOY/chatwoot.env" \
  "SECRET_KEY_BASE=$(rand 64)" \
  "MAILER_SENDER_EMAIL=Tresen AI Lokal <dev@example.invalid>"
ensure_env "$DEPLOY/app.env" "APP_MODE=demo"

echo "▶ Supabase"
if curl -fsS -o /dev/null "http://127.0.0.1:54321/auth/v1/health" 2>/dev/null; then
  echo "  läuft bereits"
else
  (cd "$ROOT" && pnpm -s db:start >/dev/null && echo "  gestartet (pnpm db:status)")
fi

echo "▶ Chatwoot CE (Image $(grep -E '^CHATWOOT_VERSION=' "$DEPLOY/.env" 2>/dev/null | cut -d= -f2 || echo 'v4.19.1-ce'))"
"${COMPOSE[@]}" up -d chatwoot-rails chatwoot-sidekiq

echo -n "  warte auf http://localhost:3100 "
for _ in $(seq 1 90); do
  if curl -fsS -o /dev/null http://localhost:3100/api 2>/dev/null; then
    echo "✔"
    break
  fi
  echo -n "."
  sleep 4
done

cat <<'TXT'

Nächste Schritte:
  1. http://localhost:3100 öffnen → ersten Super-Admin anlegen (nur lokal, fiktive Daten)
  2. Branding setzen:
       docker compose --project-name tresen-local -f deploy/docker-compose.yml -f deploy/docker-compose.local.yml \
         exec chatwoot-rails bundle exec rails runner /opt/tresen/branding.rb
  3. App starten: scripts/local-env.sh demo && pnpm db:seed && pnpm dev   (http://localhost:3000)
  4. Studio mit Chatwoot verbinden: siehe deploy/README.md („Lokal verbinden“)
TXT
