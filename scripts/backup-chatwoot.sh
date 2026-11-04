#!/bin/sh
# Backup der Chatwoot-Datenbank (pg_dump, komprimiertes Custom-Format) mit Rotation.
#
#   backup-chatwoot.sh            einmaliges Backup
#   backup-chatwoot.sh --daemon   wartet täglich auf BACKUP_AT (HH:MM, Europe/Berlin) und sichert dann
#
# Erwartet PGHOST, PGUSER, PGDATABASE, PGPASSWORD (Standard-Variablen von libpq).
# Wiederherstellen: pg_restore --clean --if-exists -d chatwoot <datei>.dump (siehe deploy/README.md)
set -eu

BACKUP_DIR="${BACKUP_DIR:-/backups}"
BACKUP_RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
BACKUP_AT="${BACKUP_AT:-03:15}"

run_backup() {
  mkdir -p "$BACKUP_DIR"
  stamp="$(date +%Y%m%d-%H%M%S)"
  target="$BACKUP_DIR/chatwoot-$stamp.dump"
  tmp="$target.partial"
  echo "[backup] starte pg_dump → $target"
  if pg_dump --format=custom --compress=9 --no-owner --file="$tmp"; then
    mv "$tmp" "$target"
    # Prüfen, ob das Archiv lesbar ist
    pg_restore --list "$target" >/dev/null
    echo "[backup] fertig ($(du -h "$target" | cut -f1))"
  else
    rm -f "$tmp"
    echo "[backup] FEHLER: pg_dump fehlgeschlagen" >&2
    return 1
  fi
  # Rotation: ältere Sicherungen löschen (nur eigene Dateien im Backup-Ordner)
  find "$BACKUP_DIR" -maxdepth 1 -type f -name 'chatwoot-*.dump' -mtime +"$BACKUP_RETENTION_DAYS" -print -delete
}

if [ "${1:-}" = "--daemon" ]; then
  echo "[backup] Daemon aktiv – tägliches Backup um $BACKUP_AT, Aufbewahrung $BACKUP_RETENTION_DAYS Tage"
  last=""
  while true; do
    now="$(date +%H:%M)"
    today="$(date +%Y-%m-%d)"
    if [ "$now" = "$BACKUP_AT" ] && [ "$last" != "$today" ]; then
      run_backup || true
      last="$today"
    fi
    sleep 20
  done
else
  run_backup
fi
