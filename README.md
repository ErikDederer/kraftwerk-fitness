# Tresen AI – KI-Assistenz für Fitnessstudios

Mandantenfähige SaaS-Anwendung (tresen.ai): Eine digitale Assistenz beantwortet Anfragen über WhatsApp, Instagram, Messenger und Website, bucht Probetrainings und übergibt an das Team. Kanäle und Team-Inbox laufen über Chatwoot (Community Edition), Wissen, Regeln, Buchungen, Einwilligungen und Kampagnen über diese App. Zielbild: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), Fortschritt: [TASKS.md](TASKS.md), offene menschliche Schritte: [HANDOFF.md](HANDOFF.md).

Funktionsumfang:

- **Kanäle** WhatsApp, Instagram, Messenger, Website-Chat über die Team-Inbox (Chatwoot CE, unverändertes Image) – Webhook → Assistenz → Antwort im selben Kanal, Übergabe an das Team
- **Assistenz** mit Studio-Stimme (Name, du/Sie), antwortet nur aus *Wissen & Regeln*, bucht Probetrainings, sendet Anmeldelinks, genau eine Erinnerung mit Einwilligung, Abmeldung jederzeit; Modell: Mock oder Claude Haiku (OpenAI als Alternative)
- **Mandantenfähig**: Studios, Ketten, Rollen, RLS je `studio_id`, Studio-Wechsel
- **Kampagnen**: Excel/CSV-Import mit Einwilligung, Reaktivierung, WhatsApp-Vorlagen, max. 1 Nachricht pro Person und Quartal
- **Tarife & Budgets** als Daten, Budgetwarnungen; Antworten an Kund·innen werden nie gestoppt
- **Self-Service**: Registrierung, Einrichtungsassistent, automatische Inbox-Einrichtung, Stripe-Abos
- **Tool-Layer & MCP-Endpunkt** für externe KI-Agenten, **CRM-Adapter** (intern, Magicline-Stub)
- **Dashboard** mit KI-Quote, Antwortzeit, WhatsApp-Ersparnis, Präsentationsmodus; öffentliche Landingpage
- **Betrieb**: Docker Compose (Chatwoot, App, Caddy, Cron, Backup) auf einem Server in Deutschland

## Stack

Next.js 16 (App Router, TypeScript) · Tailwind CSS 4 · shadcn/ui (Radix) · Supabase (PostgreSQL, Auth, RLS) · Chatwoot CE (Kanäle/Inbox) · Anthropic SDK (Claude Haiku) / OpenAI (serverseitig, nur nach Freigabe) · Stripe · Docker Compose + Caddy · Vitest · Playwright

## Modi

| | Demo (`APP_MODE=demo`) | Connected (`APP_MODE=connected`) |
|---|---|---|
| Daten | fiktive Seed-Daten in lokalem Supabase | Supabase (lokal oder EU-Projekt) |
| Login | Supabase Auth (Demo-Konten) | Supabase Auth |
| Kanäle | Simulator/Testchat, Chatwoot-Mock (kein Versand) | Chatwoot-API (echte Zustellung) |
| Assistenz | deterministischer Mock | Mock, Claude Haiku oder OpenAI (nur nach Freigabe) |
| Mitgliedschaft | lokale Simulation | Adapter für externen Anbieter |
| Kampagnen | Demo-Sender (nur im Verlauf sichtbar) | WhatsApp-Vorlagen über Chatwoot |
| CRM | intern oder Magicline-Stub (fiktiv) | intern; Magicline nach API-Zugang |

Fehlt Konfiguration, zeigt die App eine sichere Fehlerseite – es gibt keinen stillen Demo-Fallback und keine Umgehung der Anmeldung. Demo in Production erfordert zusätzlich `DEMO_ALLOW_PRODUCTION=true`.

## Voraussetzungen

- Node.js 24, pnpm 11
- Docker (für lokales Supabase)

## Schnellstart (Demo, lokal)

```bash
pnpm install
pnpm db:start                  # lokales Supabase in Docker, wendet Migrationen an
scripts/local-env.sh demo      # erzeugt .env.local aus den lokalen Schlüsseln
pnpm db:seed                   # fiktive Demo-Daten (Daten relativ zu heute)
pnpm dev                       # http://localhost:3000
```

Demo-Zugänge (fiktiv, nur lokal; Passwort = `SEED_STAFF_PASSWORD`, Standard `tresen-demo-2026`):

| E-Mail | Rolle |
|---|---|
| `inhaber@studio-nord.test` | Inhaber·in von „Demo-Studio Nord“ und „Demo-Studio Süd“ (Kette, Studio-Wechsel) |
| `team@studio-nord.test` | Team „Nord“ (keine Einstellungen, kein Export/Löschen) |
| `team@studio-sued.test` | Team „Süd“ (sieht nur Studio Süd) |

Das Seed-Skript läuft nur gegen lokale Supabase-URLs (sonst ausdrücklich `SEED_ALLOW_REMOTE=true`). Es gibt keine Selbstregistrierung; Konten legt die Studio-Verwaltung an.

## Deployment & lokales Gesamtsetup

- Produktion: ein Server mit Docker Compose (Chatwoot CE, App, Caddy, Cron, Backup) – siehe [deploy/README.md](deploy/README.md)
- Lokal mit Chatwoot: `scripts/dev-up.sh` (Chatwoot auf http://localhost:3100)
- Healthcheck: `GET /api/health`; Scheduler: `POST /api/cron/tick` (nur mit `CRON_SECRET`)

## Seiten

| Pfad | Inhalt |
|---|---|
| `/` | Öffentliche Landingpage (Tarife aus der DB) |
| `/registrieren`, `/onboarding` | Self-Service: Konto, Studio, Kanäle, Wissen, Testchat, Abo |
| `/uebersicht` | Dashboard: Kennzahlen, KI-Quote, Antwortzeit, Budget, WhatsApp-Ersparnis, Präsentationsmodus (`?praesentation=1`) |
| `/nachrichten`, `/kalender`, `/mitgliedschaften` | Gesprächsprotokoll & Testchat, Termine, Anmeldungen |
| `/kampagnen`, `/wissen`, `/kanaele`, `/datenschutz` | Verwaltung (Inhaber·in/Admin) |
| `/impressum`, `/datenschutzerklaerung`, `/agb` | Platzhalter bis zu den juristisch geprüften Texten |

## Self-Service-Onboarding

`/registrieren` → `/onboarding`: (1) Studio & Tarif, (2) Team-Inbox automatisch einrichten (Chatwoot Platform API;
Demo: simuliert) und Kanäle per Embedded Signup verbinden, (3) Wissen ausfüllen, (4) Testchat (nur lokale Testgespräche),
(5) Abo per Stripe Checkout, Verwaltung im Stripe-Kundenportal. Webhook: `POST /api/stripe/webhook`.
Weitere Studios derselben Person = Kette (−20 % per Coupon).

## Tarife, Budgets, Kampagnen

- Tarife in der Tabelle `plans` (Start 249 €/Budget 60 €, Pro 449 €/Budget 150 €, Ketten −20 % je weiterem Studio)
- **Kampagnen** (Inhaber·in/Admin): WhatsApp-Vorlagen, Excel/CSV-Import mit Einwilligungsspalte, Reaktivierung
  (letzter Besuch älter als X Tage) – nur mit Einwilligung, nie nach Abmeldung, max. 1 Nachricht pro Person und Quartal,
  Versand in Paketen alle 5 Minuten
- Budget: Warnung bei 80 %/100 %; danach „Marketing stoppen“ oder „nach Verbrauch abrechnen“.
  **Antworten an Kund·innen werden nie gestoppt.**

## MCP-Endpunkt (KI-Agenten)

`POST /api/mcp` – Model Context Protocol (Streamable HTTP, zustandslos). Zugang pro Studio unter **Kanäle → KI-Agenten**
(Token `tr_mcp_…`, nur lesen oder lesen + schreiben, jederzeit widerrufbar). Werkzeuge: `knowledge_get`,
`crm_find_contacts`, `crm_get_contact`, `crm_list_visits`, `crm_available_slots`, `crm_book_appointment`,
`consent_status`, `consent_record_opt_out`, `conversations_list`, `chatwoot_reply`, `chatwoot_label`,
`chatwoot_handoff`, `budget_status`. Dieselben Werkzeugschichten nutzt die eigene Assistenz (`src/tools/`).

```bash
curl -s https://app.tresen.ai/api/mcp -H "Authorization: Bearer tr_mcp_…" -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

## Skripte

| Befehl | Zweck |
|---|---|
| `pnpm dev` | Entwicklungsserver |
| `pnpm lint` / `pnpm typecheck` / `pnpm test` | Qualitätsprüfungen |
| `pnpm build` | Production-Build |
| `pnpm test:db` | RLS-/Datenbanktests gegen lokales Supabase (echte Nutzerrollen) |
| `pnpm test:e2e` | Playwright-Szenarien |
| `pnpm db:reset` | Datenbank neu aufsetzen + Seed |
| `pnpm db:types` | TypeScript-Typen aus dem Schema erzeugen |
| `scripts/check-secrets.sh --staged` | Secret-Prüfung vor dem Commit |

## Architektur (Kurzfassung)

```
Simulator / künftiger WhatsApp-Webhook
        │  (Service-Client, studio_id aus vertrauenswürdigem Kontext)
        ▼
src/server/assistant/engine.ts
  1. Deduplizierung + Speichern (channel_record_customer_message)
  2. Abmeldung deterministisch (channel_record_opt_out) – nie durch das Modell
  3. Zuständigkeit: nur Status „KI aktiv“ wird beantwortet
  4. Gesundheitsangaben → feste Antwort, nicht an das Modell
  5. Modell (Mock, Claude Haiku oder OpenAI) ↔ Werkzeuge mit strikten Schemas (src/tools/)
  6. Antwort nur, wenn ai_epoch unverändert (assistant_append_message)
Team-Oberfläche → Nutzer-Client (RLS) + staff_*-Funktionen (prüfen Mitgliedschaft)
```

- `src/domain/` – reine Fachlogik (Absichtserkennung, Datumsangaben, freie Slots)
- `src/assistant/` – Modellprotokoll, Werkzeug-Schemas, Runner mit Limits, Mock-Modell, Ausgabefilter
- `src/server/` – Konfiguration, Auth-Kontext, Engine, Server Actions, Abfragen
- `supabase/migrations/` – Schema, RLS, Funktionen

## Demo

Ablauf für eine 5–7-minütige Vorführung: [DEMO.md](DEMO.md). In der Demo setzt „Demo zurücksetzen“ (Sidebar, nur Inhaber·in) alle fiktiven Daten zurück.

## Simuliert vs. angebunden

| Bereich | Stand im Prototyp | Für Production nötig |
|---|---|---|
| WhatsApp | Simulator in der App; Webhook-Endpunkt mit Signaturprüfung vorbereitet (503/501) | Meta Business-Konto, Cloud API, Studio-Zuordnung je Telefonnummern-ID, Versand-Outbox mit Wiederholung, Zustellstatus, 24-h-Fenster/Vorlagen |
| Sprachmodell | deterministischer Mock (gleicher Werkzeug-Ablauf) | Modellwahl `gpt-4o-mini` vs. `gpt-4.1-mini` bestätigen, OpenAI-Projekt mit EU-Datenresidenz + DPA, dann `ASSISTANT_PROVIDER=openai` |
| Mitgliedschaftsabschluss | lokale Demo-Seite „Abschluss simulieren“ (keine Zahlung, kein Vertrag) | Anmeldeanbieter + signierter Webhook auf `membership_record_event` |
| Terminquelle | Supabase (Kalender dieser App) hinter `SchedulingProvider` | ggf. Adapter für die Studiosoftware |
| Erinnerungsjob | Knopf „24 Stunden simulieren“ (Demo) | Scheduler (z. B. pg_cron/Supabase Cron) für `process_due_followups` und `apply_retention` |
| Rate-Limits | In-Memory je Instanz | geteilter Speicher |
| Team-Verwaltung | Konten per Seed/Service-Rolle | Einladung/Rollenverwaltung mit Audit, MFA |
| Kosten | Zähler + Beispielpreise | echte Preise konfigurieren; Abrechnung bleibt beim Anbieter |

## Datenschutz & Sicherheit

Siehe [docs/PRIVACY.md](docs/PRIVACY.md) (Rollen, Datenflüsse, Rechtsgrundlagen zur Bestätigung, AVV/DPA, Fristen, Vorfälle) und [docs/SECURITY.md](docs/SECURITY.md) (Bedrohungsmodell, RLS, Assistenz-Grenzen, offene Punkte).

## Projektorganisation

Aufgaben, Status und PRs: [TASKS.md](TASKS.md). Branch-Modell: `main` bleibt auf dem Initial Commit, jede Aufgabe in eigenem Branch → PR nach `dev`.
