#!/bin/sh
# Probe-Wiederherstellung (lokal): sichert die laufende lokale Datenbank, stellt sie in eine leere zweite
# Datenbank wieder her und vergleicht Inhalt und Schutzmechanismen. Ergebnis: Exit 0 = Wiederherstellung funktioniert.
#
#   pnpm backup:check
#
# Läuft im Container der lokalen Supabase-Datenbank (dort liegen pg_dump/pg_restore in der passenden Version).
set -eu

CONTAINER="${SUPABASE_DB_CONTAINER:-supabase_db_tresen-ai}"
CHECK_DB="restore_check"
here="$(cd "$(dirname "$0")" && pwd)"
in_db() { docker exec -i "$CONTAINER" "$@"; }
sql() { in_db psql -U postgres -d "$1" -Atc "$2"; }

echo "[check] Sicherung der lokalen Datenbank"
in_db sh -c 'rm -rf /tmp/restore-check && mkdir -p /tmp/restore-check'
docker cp "$here/backup-app-db.sh" "$CONTAINER:/tmp/restore-check/backup-app-db.sh"
docker cp "$here/restore-app-db.sh" "$CONTAINER:/tmp/restore-check/restore-app-db.sh"
in_db env SUPABASE_DB_URL="postgresql://supabase_admin@localhost/postgres" sh /tmp/restore-check/backup-app-db.sh /tmp/restore-check

echo "[check] leere Datenbank anlegen und wiederherstellen"
sql postgres "drop database if exists $CHECK_DB" >/dev/null
sql postgres "create database $CHECK_DB" >/dev/null
in_db sh -c "sh /tmp/restore-check/restore-app-db.sh /tmp/restore-check/app-*.dump postgresql://supabase_admin@localhost/$CHECK_DB"

# zweiter Lauf muss abbrechen: nie in eine Datenbank mit Daten wiederherstellen
if in_db sh -c "sh /tmp/restore-check/restore-app-db.sh /tmp/restore-check/app-*.dump postgresql://supabase_admin@localhost/$CHECK_DB" >/dev/null 2>&1; then
  echo "[check] FEHLER: Wiederherstellung in eine gefüllte Datenbank wurde nicht abgelehnt" >&2
  exit 1
fi

echo "[check] vergleiche Quelle und Wiederherstellung"
fail=0
compare() {
  a="$(sql postgres "$2")"
  b="$(sql "$CHECK_DB" "$2")"
  if [ "$a" = "$b" ] && [ -n "$a" ]; then echo "  ok   $1: $a"; else echo "  FEHLER $1: Quelle=$a Wiederherstellung=$b"; fail=1; fi
}
for t in businesses staff_memberships contacts conversations messages bookings knowledge_items branch_packages communication_permissions audit_events plans; do
  compare "Zeilen $t" "select count(*) from public.$t"
done
compare "Konten (auth.users)" "select count(*) from auth.users"
compare "Tabellen mit RLS" "select count(*) from pg_tables t join pg_class c on c.relname = t.tablename and c.relnamespace = 'public'::regnamespace where t.schemaname = 'public' and c.relrowsecurity"
compare "Tabellen ohne RLS" "select count(*) from pg_tables t join pg_class c on c.relname = t.tablename and c.relnamespace = 'public'::regnamespace where t.schemaname = 'public' and not c.relrowsecurity"
compare "Richtlinien" "select count(*) from pg_policies where schemaname = 'public'"
compare "Funktionen" "select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'private')"
compare "Rechte auf Tabellen (authenticated/anon)" "select count(*) from information_schema.table_privileges where table_schema = 'public' and grantee in ('authenticated', 'anon')"
compare "Spaltenrechte (authenticated)" "select count(*) from information_schema.column_privileges where table_schema = 'public' and grantee = 'authenticated'"
compare "Ausführungsrechte (authenticated/anon)" "select count(*) from information_schema.routine_privileges where routine_schema in ('public', 'private') and grantee in ('authenticated', 'anon')"
compare "Überschneidungsschutz Buchungen" "select count(*) from pg_constraint where contype = 'x' and conrelid = 'public.bookings'::regclass"
compare "Prüfsumme Nachrichten" "select md5(string_agg(id::text || body, ',' order by id)) from public.messages"

# Der Schutz muss in der Wiederherstellung auch wirken: ohne Anmeldung keine Zeile
anon="$(sql "$CHECK_DB" "set role anon; select count(*) from public.businesses" 2>&1 | tr '\n' ' ' || true)"
case "$anon" in
  "0 "|*"permission denied"*) echo "  ok   ohne Anmeldung sichtbar: nichts" ;;
  *) echo "  FEHLER ohne Anmeldung sichtbar: $anon"; fail=1 ;;
esac

sql postgres "drop database if exists $CHECK_DB" >/dev/null
in_db sh -c 'rm -rf /tmp/restore-check'
if [ "$fail" = "0" ]; then echo "[check] Wiederherstellung geprüft: alles gleich."; else echo "[check] Wiederherstellung weicht ab." >&2; exit 1; fi
