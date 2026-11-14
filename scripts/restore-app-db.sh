#!/bin/sh
# Wiederherstellung der App-Datenbank aus einer Sicherung von scripts/backup-app-db.sh in eine LEERE Datenbank.
#
#   scripts/restore-app-db.sh backups/app-YYYYMMDD-HHMMSS.dump postgresql://…/zieldatenbank
#
# Ziel ist entweder ein frisches Supabase-Projekt (Schemas auth/extensions sind dort schon angelegt – dann
# RESTORE_SCHEMAS="public private" setzen und die Konten über Supabase wiederherstellen bzw. neu einladen)
# oder eine leere Postgres-Datenbank mit den Supabase-Rollen (Probe-Wiederherstellung, siehe restore-check.sh).
# Das Skript bricht ab, wenn im Ziel schon Tabellen der App liegen – es überschreibt nichts.
set -eu

DUMP="${1:?Sicherungsdatei fehlt}"
TARGET="${2:?Ziel-Datenbank fehlt (postgresql://…)}"
PSQL="${PSQL:-psql}"
PG_RESTORE="${PG_RESTORE:-pg_restore}"
RESTORE_SCHEMAS="${RESTORE_SCHEMAS:-public private auth}"

existing="$($PSQL "$TARGET" -Atc "select count(*) from information_schema.tables where table_schema = 'public' and table_name = 'businesses'")"
if [ "$existing" != "0" ]; then
  echo "[restore] ABBRUCH: Im Ziel gibt es bereits Daten der App. Wiederhergestellt wird nur in eine leere Datenbank." >&2
  exit 1
fi

echo "[restore] Erweiterungen vorbereiten"
$PSQL "$TARGET" -v ON_ERROR_STOP=1 -q <<'SQL'
create schema if not exists extensions;
create extension if not exists btree_gist with schema extensions;
create extension if not exists pg_trgm with schema extensions;
create extension if not exists pgcrypto with schema extensions;
create extension if not exists "uuid-ossp" with schema extensions;
SQL

args=""
for s in $RESTORE_SCHEMAS; do
  args="$args --schema=$s"
  # pg_restore legt mit --schema nur den Inhalt an, nicht das Schema selbst
  $PSQL "$TARGET" -v ON_ERROR_STOP=1 -q -c "create schema if not exists \"$s\""
done
echo "[restore] spiele $DUMP ein (Schemas: $RESTORE_SCHEMAS)"
# shellcheck disable=SC2086
$PG_RESTORE --dbname="$TARGET" --no-owner --exit-on-error --single-transaction $args "$DUMP"
echo "[restore] fertig"
