#!/bin/sh
# Ruft den geschützten Scheduler-Endpunkt der App in festen Abständen auf.
# Die App entscheidet selbst, was fällig ist (Erinnerungen, Kampagnenpakete, Outbox, Budgetwarnungen).
set -u
URL="${CRON_URL:-http://app:3000/api/cron/tick}"
INTERVAL="${CRON_INTERVAL_SECONDS:-300}"

if [ -z "${CRON_SECRET:-}" ]; then
  echo "[cron] CRON_SECRET fehlt – Abbruch" >&2
  exit 1
fi

echo "[cron] Tick alle ${INTERVAL}s → $URL"
while true; do
  if ! curl -fsS -m 120 -X POST -H "Authorization: Bearer ${CRON_SECRET}" "$URL" >/dev/null; then
    echo "[cron] Tick fehlgeschlagen ($(date -u +%FT%TZ))" >&2
  fi
  sleep "$INTERVAL"
done
