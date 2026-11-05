# Tresen AI – KI-Assistenz für Fitnessstudios

Mandantenfähige SaaS-Anwendung (tresen.ai): Eine digitale Assistenz beantwortet Anfragen über WhatsApp, Instagram, Messenger und Website, bucht Probetrainings und übergibt an das Team. Kanäle und Team-Inbox laufen über Chatwoot (Community Edition), Wissen, Regeln, Buchungen, Einwilligungen und Kampagnen über diese App. Zielbild: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), Fortschritt: [TASKS.md](TASKS.md), offene menschliche Schritte: [HANDOFF.md](HANDOFF.md).

Funktionsumfang:

- **Für Studio-Inhaber·innen ohne Technikkenntnisse**: Abo auf der Website, alles selbst einrichten, eine klare Aktion pro Bildschirm, überall „du“
- **Kanäle** WhatsApp, Instagram, Messenger, Website-Chat über die Team-Inbox (Chatwoot CE, unverändertes Image) – eine Karte je Kanal mit einem „Verbinden“-Knopf; Account, Bot, Team und Webhook legt die App automatisch an
- **Assistentin** mit Studio-Stimme (Name, du/Sie), antwortet nur aus dem Fragebogen „Über dein Studio“, bucht Probetrainings, sendet Anmeldelinks, genau eine Erinnerung mit Einwilligung, Abmeldung jederzeit; Modell: Mock oder Claude Haiku (OpenAI als Alternative)
- **Kunden zurückholen**: Schritt-Assistent (Wen? → Text → pro Tag → Vorschau mit Anzahl und Kosten → Starten), nur mit Einwilligung, max. 1 Nachricht pro Person und Quartal; leere Vorschau erklärt die Gründe; im Gespräch als „Kampagne“ mit Status „Wartet auf Antwort“
- **Kontakte**: Einwilligung (am Empfang, Formular, …) und Widerspruch mit Nachweis erfassen, Export, Anonymisieren
- **Team**: Mitglieder per E-Mail einladen (Team/Admin), Einladung annehmen, entfernen
- **Testchat** bucht nur Testtermine: sie blockieren keine echten Slots und verschwinden nach 24 h
- **Start** mit vier Kennzahlen, „Braucht deine Aufmerksamkeit“, Checkliste „Noch offen“, WhatsApp-Ersparnis nach Meta-Preisen
- **Mandantenfähig**: Studios, Ketten, Rollen, RLS je `studio_id`, Studio-Wechsel
- **Tarife & Budgets** als Daten, Budgetwarnungen; Antworten an Kund·innen werden nie gestoppt
- **Tool-Layer & MCP-Endpunkt** für externe KI-Agenten, **CRM-Adapter** (intern, Magicline-Stub)
- **Betrieb**: Docker Compose (Chatwoot, App, Caddy, Cron, Backup) auf einem Server in Deutschland

## Stack

Next.js 16 (App Router, TypeScript) · Tailwind CSS 4 · shadcn/ui (Radix) · Supabase (PostgreSQL, Auth, RLS) · Chatwoot CE (Kanäle/Inbox) · Anthropic SDK (Claude Haiku) / OpenAI (serverseitig, nur nach Freigabe) · Stripe · Docker Compose + Caddy · Vitest · Playwright

## Modi

| | Demo (`APP_MODE=demo`) | Connected (`APP_MODE=connected`) |
|---|---|---|
| Daten | fiktive Seed-Daten in lokalem Supabase | Supabase (lokal oder EU-Projekt) |
| Login | Supabase Auth (Demo-Konten) | Supabase Auth |
| Kanäle | Testchat, Kanal-Karten simuliert, Chatwoot-Mock (kein Versand) | Chatwoot-API (echte Zustellung), automatische Einrichtung per Platform API |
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

Das Seed-Skript läuft nur gegen lokale Supabase-URLs (sonst ausdrücklich `SEED_ALLOW_REMOTE=true`). Neue Studios registrieren sich selbst unter `/registrieren` (abschaltbar mit `SIGNUP_ENABLED=false`).

## Deployment & lokales Gesamtsetup

- Produktion: ein Server mit Docker Compose (Chatwoot CE, App, Caddy, Cron, Backup) – siehe [deploy/README.md](deploy/README.md)
- Lokal mit Chatwoot: `scripts/dev-up.sh` (Chatwoot auf http://localhost:3100)
- Healthcheck: `GET /api/health`; Scheduler: `POST /api/cron/tick` (nur mit `CRON_SECRET`)

## Seiten

Navigation mit sieben Punkten (alte Pfade leiten weiter, Parameter bleiben erhalten):

| Pfad | Inhalt | früher |
|---|---|---|
| `/start` | 4 Kennzahlen, „Braucht deine Aufmerksamkeit“ (max. 5), Checkliste „Noch offen“, „Mehr Details“ (KI-Quote, Antwortzeit, Ersparnis, Termine, Verbrauch), Präsentationsmodus `?praesentation=1` | `/uebersicht` |
| `/gespraeche` | Gesprächsprotokoll, Übernehmen/Abschließen, Testchat je Kanal | `/nachrichten` |
| `/termine` | Wochenkalender, Zeiten der Trainer·innen | `/kalender` |
| `/kontakte` | eine Liste mit Filtern; Kontaktkarte mit Anmeldung, Erinnerungen/Werbung + Widerspruch, Export, Anonymisieren | `/mitgliedschaften`, `/datenschutz` |
| `/zurueckholen` | Kunden zurückholen (Schritt-Assistent, Import und Texte als Schritte) | `/kampagnen` |
| `/assistentin` | Fragebogen „Über dein Studio“ mit Beispielen + Testchat | `/wissen` |
| `/einstellungen` | Kanäle, Tarif & Budget, Team, Datenaufbewahrung, „Erweitert“ (Team-Inbox-Felder, MCP, Modell) | `/kanaele` |
| `/`, `/registrieren`, `/onboarding` | Landingpage (Tarife aus der DB), Registrierung, Einrichtung in 4 Schritten | |
| `/impressum`, `/datenschutzerklaerung`, `/agb` | Platzhalter bis zu den juristisch geprüften Texten (`LEGAL_CONTACT_EMAIL`) | |

## Self-Service-Onboarding

`/registrieren` → `/onboarding` in vier Schritten, jederzeit unterbrechbar („Später weitermachen“):
(1) Studio & Tarif – dabei legt die App die Team-Inbox automatisch an (Chatwoot Platform API: Account, Inhaber·in,
Agent Bot, Einrichtungs-Nutzer, Team „Empfang“; Demo: simuliert), (2) Kanäle verbinden (Karten), (3) Über dein Studio,
(4) Ausprobieren im Testchat. Danach zeigt „Start“ die Checkliste „Noch offen“ (u. a. Abo per Stripe Checkout unter
Einstellungen → Tarif & Budget, Verwaltung im Stripe-Kundenportal). Webhook: `POST /api/stripe/webhook`.
Weitere Studios derselben Person = Kette (−20 % per Coupon).

## Tarife, Budgets, Kunden zurückholen

- Tarife in der Tabelle `plans` (Start 249 €/Budget 60 €, Pro 449 €/Budget 150 €, Ketten −20 % je weiterem Studio)
- **Kunden zurückholen** (Inhaber·in/Admin, Tarif Pro): Wen? (inaktiv seit X Tagen oder Excel/CSV-Import mit
  Einwilligungsspalte) → Text (freigegebene WhatsApp-Vorlage oder neu schreiben) → Nachrichten pro Tag → Vorschau mit
  Anzahl, geschätzten Kosten und Dauer → Starten. Nur mit Einwilligung, nie nach Abmeldung, max. 1 Nachricht pro Person
  und Quartal (DB-Constraint), Versand in kleinen Paketen bis zum Tageslimit (`campaigns.daily_limit`)
- WhatsApp-Preise (Meta, DE) konfigurierbar: `META_PRICE_MARKETING_EUR` (0,1131), `META_PRICE_UTILITY_EUR` und
  `META_PRICE_SERVICE_EUR` (0,0456), `META_FREE_SERVICE_CONVERSATIONS` (1000/Monat); Instagram, Messenger, Website-Chat kostenlos
- Budget: Warnung bei 80 %/100 %; danach „Marketing stoppen“ oder „nach Verbrauch abrechnen“.
  **Antworten an Kund·innen werden nie gestoppt.**

## MCP-Endpunkt (KI-Agenten)

`POST /api/mcp` – Model Context Protocol (Streamable HTTP, zustandslos). Zugang pro Studio unter **Einstellungen → Erweitert → KI-Agenten**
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
Kund·in (WhatsApp · Instagram · Messenger · Website-Chat)
   │
   ▼
Chatwoot CE (Team-Inbox, je Studio ein Account) ──Agent-Bot-Webhook──►  POST /api/channels/chatwoot/<token>
                                                                            │ Token → Studio, Account-Abgleich, optional HMAC,
                                                                            │ Deduplizierung, Antwort 200 sofort
                                                                            ▼
                                                    src/server/assistant/engine.ts (im Hintergrund)
                                                      Abmeldung → Zuständigkeit → Einwilligung → Gesundheitsfilter
                                                      → Modell (Mock · Claude Haiku · OpenAI) ↔ Werkzeuge (src/tools/)
                                                      → Antwort nur bei unverändertem ai_epoch
                                                                            │
                                                                            ▼
                                                    Outbox → Chatwoot-API → Kanal   (Übergabe: Status „open“, Label, Team „Empfang“)
Inhaber·in → Next.js-App (Supabase Auth, RLS je studio_id) · Scheduler /api/cron/tick · MCP /api/mcp · Stripe-Webhook
```

- `src/domain/` – reine Fachlogik (Absichten, Datumsangaben, Slots, Preise/Ersparnis, Kanäle, Fragebogen)
- `src/assistant/` – Modellprotokoll, Runner mit Limits, Mock-Modell, Ausgabefilter
- `src/server/` – Konfiguration, Auth-Kontext, Engine, Chatwoot (Webhook, Outbox, Platform-Einrichtung, Kanal-Abgleich), Kampagnen, Abrechnung, Server Actions, Abfragen
- `supabase/migrations/` – Schema, RLS, Funktionen
- Ausführlich: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)

## Demo

Ablauf für eine Vorführung: [DEMO.md](DEMO.md). Demo-Aktionen („24 Stunden simulieren“, „Demo zurücksetzen“) liegen im **Demo-Menü** der Seitenleiste – nur im Demo-Modus.

## Simuliert vs. angebunden

| Bereich | Demo (heute lokal) | Angebunden (Connected) | Offen (HANDOFF.md) |
|---|---|---|---|
| Kanäle & Team-Inbox | Kanal-Karten und Team-Inbox simuliert, Chatwoot-Mock, Testchat | **Chatwoot CE**: automatische Einrichtung per Platform API (Account, Bot, Einrichtungs-Nutzer, Team), Webhook → Engine → Outbox, Übergabe; Website-Chat per Klick; lokal gegen Chatwoot 4.19.1 geprüft | Server/Domain (H1, H2, H8), Meta-App für WhatsApp/Instagram/Messenger (H4) |
| Sprachmodell | deterministischer Mock (gleicher Werkzeugablauf) | **Claude Haiku** (Anthropic, Standard) oder OpenAI – nur mit `*_PROCESSING_TERMS_CONFIRMED=true` | API-Key + DPA (H5) |
| Abos & Zahlung | Hinweis „Online-Zahlung wird eingerichtet“ | **Stripe** Checkout, Kundenportal, Webhook mit Signaturprüfung → `studio_subscriptions` | Konto, Produkte, Webhook, Steuern (H7) |
| Kunden zurückholen | Demo-Sender (nur im Verlauf sichtbar) | WhatsApp-Vorlagen über Chatwoot mit dem Token des Einrichtungs-Nutzers | Vorlagen bei Meta freigeben, Testversand (T1, T2) |
| Mitgliedschaftsabschluss | lokale Demo-Seite „Abschluss simulieren“ | signierter Anbieter-Webhook auf `membership_record_event` | Anmeldeanbieter je Studio |
| Termine/CRM | eigener Kalender (Supabase) | intern; Magicline-Adapter als Stub | Magicline-API (H6) |
| Scheduler | Demo-Menü „24 Stunden simulieren“ | Cron-Container → `/api/cron/tick` (Erinnerungen, Outbox, Kampagnen, Budget, Testbuchungen aufräumen) | – |
| Kosten/Ersparnis | Beispielwerte | Meta- und Modellpreise per Env | Preise pflegen (T4) |
| Rate-Limits | In-Memory je Instanz | In-Memory je Instanz | geteilter Speicher bei mehreren Instanzen |
| Team-Einladung | Einladungslink zum Kopieren (keine E-Mail) | Einladung per E-Mail über Supabase Auth, annehmen unter `/einladung`, Mitglieder entfernen | SMTP in Supabase (H3); Agent in Chatwoot separat (T6) |

## Datenschutz & Sicherheit

Siehe [docs/PRIVACY.md](docs/PRIVACY.md) (Rollen, Datenflüsse, Rechtsgrundlagen zur Bestätigung, AVV/DPA, Fristen, Vorfälle) und [docs/SECURITY.md](docs/SECURITY.md) (Bedrohungsmodell, RLS, Assistenz-Grenzen, offene Punkte).

## Projektorganisation

Aufgaben, Status und PRs: [TASKS.md](TASKS.md). Branch-Modell: `main` bleibt auf dem Initial Commit, jede Aufgabe in eigenem Branch → PR nach `dev`.
