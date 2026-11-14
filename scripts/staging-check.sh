#!/bin/sh
# Prüft eine laufende Testumgebung von außen – ohne Zugangsdaten.
#
#   scripts/staging-check.sh https://staging.deine-domain.de
#
# Exit 0 = alle Prüfungen bestanden. Die Liste entspricht docs/STAGING.md, Abschnitt „Automatisch geprüft“.
set -eu

BASE="${1:?Adresse der Testumgebung fehlt (z. B. https://staging.deine-domain.de)}"
BASE="${BASE%/}"
fail=0
ok() { echo "  ok     $1"; }
bad() { echo "  FEHLER $1"; fail=1; }

health="$(curl -fsS --max-time 10 "$BASE/api/health" || true)"
case "$health" in
  *'"status":"ok"'*) ok "Healthcheck: ok" ;;
  *'"status":"degraded"'*) bad "Healthcheck: eingeschränkt – $health" ;;
  *) bad "Healthcheck nicht erreichbar oder nicht bereit: $health" ;;
esac
case "$health" in *'"database":"ok"'*) ok "Datenbank erreichbar" ;; *) bad "Datenbank nicht erreichbar" ;; esac
case "$health" in *secret*|*password*|*key*) bad "Healthcheck verrät Details" ;; *) ok "Healthcheck ohne Details" ;; esac

robots="$(curl -fsS --max-time 10 "$BASE/robots.txt" || true)"
if echo "$robots" | grep -q "^Disallow: /$"; then ok "Suchmaschinen ausgesperrt (robots.txt)"; else bad "robots.txt sperrt nicht alles – APP_STAGE=staging gesetzt?"; fi

code() { curl -s -o /dev/null -w "%{http_code}" --max-time 10 "$@"; }
[ "$(code "$BASE/login")" = "200" ] && ok "Anmeldeseite lädt" || bad "Anmeldeseite lädt nicht"
[ "$(code "$BASE/")" = "200" ] && ok "Startseite lädt" || bad "Startseite lädt nicht"
start="$(code "$BASE/start")"
case "$start" in 302|303|307|308) ok "App ohne Anmeldung geschützt (Weiterleitung)" ;; *) bad "/start ohne Anmeldung: HTTP $start" ;; esac
[ "$(code -X POST "$BASE/api/cron/tick")" = "401" ] && ok "Scheduler nur mit Secret" || bad "Scheduler ohne Secret nicht abgelehnt"
[ "$(code -X POST "$BASE/api/mcp")" = "401" ] && ok "MCP nur mit Token" || bad "MCP ohne Token nicht abgelehnt"

headers="$(curl -sI --max-time 10 "$BASE/login" | tr -d '\r' | tr 'A-Z' 'a-z')"
echo "$headers" | grep -q "^content-security-policy:" && ok "Content-Security-Policy gesetzt" || bad "Content-Security-Policy fehlt"
echo "$headers" | grep -q "^x-frame-options:\|frame-ancestors" && ok "Einbetten in fremde Seiten verboten" || bad "Schutz gegen Einbetten fehlt"
case "$BASE" in
  https://*) echo "$headers" | grep -q "^strict-transport-security:" && ok "HSTS gesetzt" || bad "HSTS fehlt (Caddy/Proxy prüfen)" ;;
  *) echo "  –      HSTS übersprungen (kein https)" ;;
esac

if [ "$fail" = "0" ]; then echo "Testumgebung: alle Prüfungen bestanden."; else echo "Testumgebung: Es gibt Abweichungen." >&2; exit 1; fi
