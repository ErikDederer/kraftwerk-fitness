#!/usr/bin/env bash
# Einfache Prüfung auf versehentlich eingecheckte Secrets und unerwünschte Dateien.
# Nutzung: scripts/check-secrets.sh [--staged|--all]
set -euo pipefail
mode="${1:---staged}"
if [[ "$mode" == "--all" ]]; then
  files=$(git ls-files)
else
  files=$(git diff --cached --name-only --diff-filter=ACMR)
fi
[[ -z "$files" ]] && { echo "Keine Dateien zu prüfen."; exit 0; }

status=0
# Verbotene Dateien
if echo "$files" | grep -E '(^|/)\.env($|\.)' | grep -v '\.env\.example$'; then
  echo "✖ .env-Datei darf nicht eingecheckt werden"; status=1
fi
if echo "$files" | grep -E '\.(pem|key|p12)$'; then
  echo "✖ Schlüsseldatei darf nicht eingecheckt werden"; status=1
fi
# Muster für echte Schlüssel (Beispielwerte in Tests sind mit x aufgefüllt)
pattern='(sb_secret_[A-Za-z0-9_-]{20,}|sk-(proj-)?[A-Za-z0-9_-]{20,}|eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|ghp_[A-Za-z0-9]{30,}|gho_[A-Za-z0-9]{30,})'
while IFS= read -r f; do
  [[ -f "$f" ]] || continue
  [[ "$f" == "pnpm-lock.yaml" ]] && continue
  if grep -EnI "$pattern" "$f" | grep -vE 'x{16,}'; then
    echo "✖ Mögliches Secret in $f"; status=1
  fi
done <<< "$files"
[[ $status -eq 0 ]] && echo "✔ Keine Secrets gefunden ($(echo "$files" | wc -l | tr -d ' ') Dateien)."
exit $status
