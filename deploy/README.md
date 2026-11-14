# Deployment – Tresen AI

Ein Server (Hetzner, Deutschland) mit Docker Compose. Supabase läuft getrennt in der Cloud (EU).

| Dienst | Image | Aufgabe |
|---|---|---|
| `chatwoot-rails`, `chatwoot-sidekiq` | `chatwoot/chatwoot:v4.19.1-ce` (offiziell, unverändert) | Kanäle, Team-Inbox |
| `chatwoot-migrate` | dasselbe | DB-Migration bei jedem Start (`db:chatwoot_prepare`) |
| `chatwoot-db` | `pgvector/pgvector:pg16` | Datenbank von Chatwoot |
| `redis` | `redis:7-alpine` | Queue/Cache von Chatwoot |
| `app` | `deploy/Dockerfile` (Next.js standalone) | Tresen-App |
| `caddy` | `caddy:2-alpine` | HTTPS (Let's Encrypt), Reverse Proxy, eigene Logos |
| `cron` | `curlimages/curl` | ruft alle 5 Min. `POST /api/cron/tick` auf (intern) |
| `backup` | `pgvector/pgvector:pg16` | nächtlicher `pg_dump` der Chatwoot-DB, Rotation |

Lizenz: Es wird nur das **Community-Edition-Image** (`*-ce`) verwendet – es enthält den `enterprise/`-Ordner nicht.
Chatwoot wird nicht geforkt; Branding nur über Installationseinstellungen (`deploy/chatwoot/branding.rb`)
und von Caddy ausgelieferte eigene Logos (`deploy/brand-assets/`). Die LICENSE-Hinweise von Chatwoot bleiben unverändert.

## Erstinstallation (Produktion)

Voraussetzungen aus [HANDOFF.md](../HANDOFF.md): H1 (Server), H2 (DNS), H3 (Supabase).

```bash
git clone <repo> /opt/tresen && cd /opt/tresen/deploy
cp .env.example .env && cp chatwoot.env.example chatwoot.env && cp app.env.example app.env
chmod 600 .env chatwoot.env app.env
# Werte eintragen (openssl rand -hex 32 für Passwörter/Secrets)
docker compose config --quiet          # Syntax + Pflichtvariablen prüfen
docker compose up -d --build
docker compose ps                      # alle Dienste „healthy“/„running“?
```

Danach:

1. `https://inbox.<domain>` → Super-Admin anlegen (Passwort-Manager!).
2. Branding (die einmalige Super-Admin-Einrichtungsseite behält den Originaltitel; sie sieht nur der Betreiber): `docker compose exec -e TRESEN_APP_URL=https://app.<domain> chatwoot-rails bundle exec rails runner /opt/tresen/branding.rb`
3. Super-Admin → Platform Apps → App „Tresen“ anlegen → Token als `CHATWOOT_PLATFORM_TOKEN` in `app.env` (HANDOFF.md H8), `docker compose up -d app`.
4. Supabase-Migrationen einspielen: lokal `pnpm exec supabase link --project-ref <ref> && pnpm exec supabase db push`.
5. `curl https://app.<domain>/api/health` → `{"status":"ok"}`.

## Updates

```bash
git pull
docker compose build app && docker compose up -d app
# Chatwoot: CHATWOOT_VERSION in .env anheben (nur *-ce), Release-Notes prüfen, vorher Backup:
docker compose exec backup sh /opt/tresen/backup-chatwoot.sh
docker compose pull chatwoot-rails && docker compose up -d
```

## Backup & Wiederherstellung

- Automatisch täglich um `BACKUP_AT` (Standard 03:15, Europe/Berlin) nach `BACKUP_HOST_DIR` (Standard `deploy/backups/`), Aufbewahrung `BACKUP_RETENTION_DAYS` (14).
- Jede Sicherung wird nach dem Schreiben mit `pg_restore --list` geprüft.
- **Offsite-Kopie** (z. B. Hetzner Storage Box per `rsync`/`restic`) ist Teil der Go-Live-Checkliste – HANDOFF.md.
- Manuell: `docker compose exec backup sh /opt/tresen/backup-chatwoot.sh`
- Wiederherstellen:
  ```bash
  docker compose stop chatwoot-rails chatwoot-sidekiq
  docker compose exec -T chatwoot-db pg_restore --clean --if-exists -U chatwoot -d chatwoot < backups/chatwoot-YYYYMMDD-HHMMSS.dump
  docker compose start chatwoot-rails chatwoot-sidekiq
  ```
- **App-Datenbank (Supabase):** Supabase Pro sichert täglich (PITR optional). Die eigene, unabhängige Kopie:
  ```bash
  SUPABASE_DB_URL=postgresql://… scripts/backup-app-db.sh /pfad/zu/backups      # sichern (public, private, auth)
  RESTORE_SCHEMAS="public private" scripts/restore-app-db.sh backups/app-….dump postgresql://…/leeres-projekt
  ```
  Das Wiederherstellen bricht ab, wenn im Ziel schon Daten liegen. Die Dateien enthalten personenbezogene Daten – nur verschlüsselt ablegen (H9).
- **Geprüft:** `pnpm backup:check` sichert die lokale Datenbank, stellt sie in eine leere Datenbank wieder her und vergleicht Zeilen, Prüfsumme der Nachrichten, RLS, Richtlinien, Rechte und Funktionen. Läuft in der CI bei jedem PR.

## Lokal

```bash
scripts/dev-up.sh            # Supabase + Chatwoot CE (http://localhost:3100)
scripts/local-env.sh demo && pnpm db:seed && pnpm dev
scripts/dev-up.sh down       # Chatwoot stoppen
```

Lokal gibt es kein Caddy – eigene Logos erscheinen daher erst in der Produktion.

### Lokal verbinden (Studio ↔ Chatwoot) – End-to-End-Test

```bash
pnpm build
APP_MODE=connected APP_BASE_URL=http://localhost:3005 pnpm exec next start -p 3005 &
APP_URL=http://localhost:3005 pnpm exec tsx scripts/chatwoot-smoke.ts
```

Das Skript legt in Chatwoot (lokal, fiktiv) Account, API-Inbox, Team und Agent Bot an
(`deploy/chatwoot/local-setup.rb`), verknüpft „Demo-Studio Nord“, schreibt als Kundin über die öffentliche
Inbox-API und prüft Antwort, Übergabe (Status „open“, Label, Team, private Notiz) und HMAC-Signatur.
Lokal erlaubt `SAFE_FETCH_ALLOW_PRIVATE_NETWORK=true` Webhooks an `host.docker.internal` – **in Produktion nicht setzen**.

### Studio in Produktion verbinden (manuell – nur für Altfälle)

Seit Aufgabe 20 legt die App beim Anlegen eines Studios alles automatisch an (Account, Inhaber·in, Agent Bot,
Einrichtungs-Nutzer, Team „Empfang“) und weist neuen Inboxen die Assistenz selbst zu – Voraussetzung ist
`CHATWOOT_PLATFORM_TOKEN`. Manuell nur, wenn das nicht möglich war:

1. Chatwoot-Super-Admin: Account für das Studio anlegen, Inhaber·in als Administrator einladen.
2. Im Account: Kanal anlegen (WhatsApp/Instagram/Messenger/Website), Team „Empfang“ anlegen.
3. Agent Bot anlegen (Super-Admin → Agent Bots oder per Platform-API), Outgoing-URL zunächst leer, Bot der Inbox zuweisen.
4. In der App unter **Einstellungen → Erweitert → Team-Inbox**: Account-ID, Team-ID, Bot-Token (und Bot-Secret als Webhook-Secret) eintragen →
   angezeigte Webhook-URL `https://app.<domain>/api/channels/chatwoot/<token>` als Outgoing-URL des Bots speichern.

## Sicherheit

- Nur Ports 80/443 öffentlich; Chatwoot-DB/Redis ohne Port-Freigabe, App nur über Caddy.
- `/api/cron/*` ist von außen gesperrt (Caddy) und zusätzlich per `CRON_SECRET` geschützt.
- `.env*` sind gitignored (`chmod 600`), Vorlagen enthalten keine Werte.
