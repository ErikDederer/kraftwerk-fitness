#!/bin/sh
# Sicherung der App-Datenbank (Supabase/Postgres): Schemas public, private und auth (Konten, Zwei-Faktor) als pg_dump im Custom-Format.
#
#   SUPABASE_DB_URL=postgresql://… scripts/backup-app-db.sh [Zielordner]
#
# Supabase Pro sichert zusätzlich selbst (täglich, optional PITR). Diese Sicherung ist die eigene, vom Anbieter
# unabhängige Kopie – und die Grundlage für scripts/restore-app-db.sh. Die Datei enthält personenbezogene Daten:
# nur verschlüsselt ablegen (z. B. restic) und nie ins Repository.
set -eu

: "${SUPABASE_DB_URL:?SUPABASE_DB_URL fehlt (Verbindungszeichenfolge der Datenbank)}"
BACKUP_DIR="${1:-${BACKUP_DIR:-./backups}}"
PG_DUMP="${PG_DUMP:-pg_dump}"
PG_RESTORE="${PG_RESTORE:-pg_restore}"

mkdir -p "$BACKUP_DIR"
target="$BACKUP_DIR/app-$(date +%Y%m%d-%H%M%S).dump"
tmp="$target.partial"
echo "[backup] starte pg_dump → $target"
if $PG_DUMP "$SUPABASE_DB_URL" --format=custom --compress=9 --no-owner --schema=public --schema=private --schema=auth --file="$tmp"; then
  mv "$tmp" "$target"
  $PG_RESTORE --list "$target" >/dev/null
  echo "[backup] fertig ($(du -h "$target" | cut -f1))"
else
  rm -f "$tmp"
  echo "[backup] FEHLER: pg_dump fehlgeschlagen" >&2
  exit 1
fi
