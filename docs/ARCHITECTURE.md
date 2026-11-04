# Architektur – Tresen AI

Tresen AI ist eine mandantenfähige KI-Assistenz für Fitnessstudios (SaaS, Domain tresen.ai).
Kund·innen schreiben über WhatsApp, Instagram, Facebook Messenger oder das Website-Widget;
die Assistenz beantwortet Fragen aus dem hinterlegten Wissen, bucht Probetrainings,
übergibt an das Team und führt – nur mit Einwilligung – Reaktivierungskampagnen durch.

> Stand: umgesetzt (Produktplan 9–16, siehe [TASKS.md](../TASKS.md)). Was noch menschliches Handeln braucht
> (Zugänge, Verträge), steht in [HANDOFF.md](../HANDOFF.md); der Pilotablauf in [PILOT.md](PILOT.md).

## 1. Bausteine

```
           Kund·innen (WhatsApp · Instagram · Messenger · Website-Widget)
                                   │
                                   ▼
┌───────────────────────────── Hetzner-Server (DE), Docker Compose ─────────────────────────────┐
│                                                                                                │
│  Caddy (HTTPS)  ──►  inbox.<domain>  ──►  Chatwoot CE (Rails + Sidekiq + Postgres + Redis)      │
│        │                                      │  ▲                                             │
│        │                         Agent-Bot-   │  │ Application-API (Antworten, Labels,         │
│        │                         Webhook      ▼  │ Status, Team-Zuweisung)                     │
│        └──────────►  app.<domain>  ──►  Tresen-App (Next.js)                                    │
│                                         ├─ Assistenz-Engine (src/server/assistant)              │
│                                         ├─ Tool-Layer (src/tools) ──► /api/mcp (MCP)            │
│                                         ├─ CRM-Adapter (Magicline · intern)                     │
│                                         ├─ Admin-Bereich für Inhaber·innen                      │
│                                         └─ Scheduler (/api/cron/*, ausgelöst per Cron-Container)│
│                                                                                                │
│  Nächtliches Backup der Chatwoot-DB (pg_dump, Rotation)                                         │
└────────────────────────────────────────────────────────────────────────────────────────────────┘
                                   │ HTTPS (Service-Rolle, serverseitig)
                                   ▼
                        Supabase Pro (EU) – unsere Daten, RLS je studio_id
```

| Baustein | Verantwortung | Nicht zuständig für |
|---|---|---|
| **Chatwoot CE** (offizielles Image `chatwoot/chatwoot:*-ce`, unverändert) | Kanäle (WhatsApp Cloud API, Instagram, Messenger, Widget), Inbox, Login/Rollen der Mitarbeitenden, ein Account pro Studio | Wissen, Regeln, Buchungen, Einwilligungen, Kampagnen, Abrechnung |
| **Tresen-App** (dieses Repo) | Gehirn (Engine + Tools), Verwaltung (Admin), MCP-Endpunkt, Scheduler, Onboarding, Abos | Darstellung von Gesprächen für das Team (macht Chatwoot) |
| **Supabase** | Studios, Tarife, Kontakte-Spiegel, Gesprächszustand, Buchungen, Einwilligungen, Abmeldungen, Budgets, Wissen, Audit | Kanal-Zugangsdaten von Meta (liegen in Chatwoot) |

### Lizenz- und Markenregeln für Chatwoot
- Nur das CE-Image (enthält keinen `enterprise/`-Ordner). Kein Captain, kein SSO, keine Enterprise-Features.
- Kein Fork. Anbindung ausschließlich über Application-/Platform-API, Webhooks und Agent Bot.
- Kein Chatwoot-Name/-Logo in unserer Oberfläche. In der Chatwoot-Instanz werden Name und Logo über
  Installationseinstellungen/Umgebungsvariablen und von Caddy ausgelieferte eigene Logo-Dateien ersetzt
  (siehe `deploy/`). LICENSE-Hinweise von Chatwoot bleiben unangetastet.

## 2. Mandantentrennung

- Jede fachliche Tabelle trägt `studio_id`; Fremdschlüssel innerhalb eines Studios sind zusammengesetzt
  `(studio_id, id)`. RLS auf allen Tabellen; Zugriff nur über `staff_memberships` (Rollen owner/admin/staff).
- Alles Studio-Spezifische (Name, Name der Assistenz, Anrede, Wissen, Regeln, Leistungen, Trainer·innen,
  Tarif, Budgetregel, Kanäle) liegt in der Datenbank – nichts ist im Code auf ein Studio zugeschnitten.
- Zuordnung Studio ↔ Chatwoot: `chatwoot_links` (Account-ID, Inbox-IDs, Agent-Bot-ID, verschlüsselter
  Bot-Token, Hash des Webhook-Tokens, Team-ID für Übergaben). Kontakte und Gespräche speichern
  `chatwoot_contact_id` bzw. `chatwoot_conversation_id`.
- Eingehende Webhooks werden **ausschließlich** über das Webhook-Token in der URL einem Studio zugeordnet;
  die im Payload genannte Account-ID muss dazu passen, sonst wird verworfen.
- MCP-Zugriffe authentifizieren sich mit einem Token pro Studio (`mcp_tokens`, nur Hash gespeichert);
  das Studio ergibt sich aus dem Token, nie aus Tool-Argumenten.

## 3. Datenfluss einer Nachricht

```
1  Kundin schreibt per WhatsApp ─► Meta ─► Chatwoot (Inbox des Studios, Status „pending“, Agent Bot aktiv)
2  Chatwoot ─► POST https://app.<domain>/api/channels/chatwoot/<webhook-token>   (event=message_created, incoming)
   (öffentliche URL über Caddy – Chatwoots SSRF-Schutz bleibt aktiv)
3  App: Token → Studio; optional HMAC-Prüfung (X-Chatwoot-Signature über "<timestamp>.<body>")
4  App: Kontakt + Gespräch per chatwoot_*_id finden oder anlegen (Upsert, studio-gebunden)
5  App: channel_record_customer_message – Deduplizierung über (provider, external_id = Chatwoot-Message-ID)
6  Antwort 200 sofort; Verarbeitung mit after() im Hintergrund
7  Engine: Abmeldung → Zuständigkeit → Einwilligungsfragen → Gesundheitsfilter → Modell + Tools
          (Tools: Wissen, freie Termine, Buchung über CrmProvider, Mitgliedschaft, Übergabe)
8  Engine schreibt Antworten in messages (delivery_status = pending, gesichert über ai_epoch)
9  Outbox: zustellen über Chatwoot-API (POST …/conversations/:id/messages) ─► Chatwoot ─► WhatsApp
          → delivery_status = sent + external_id; Fehler → failed (+ erneuter Versuch per Cron)
10 Übergabe: Tool handoff_to_staff ─► Chatwoot: Status „open“, Label „team-erforderlich“,
          Team-Zuweisung, private Notiz mit Grund. Die KI schweigt ab jetzt (ai_epoch).
```

Rückkanal aus Chatwoot (Team arbeitet ausschließlich in Chatwoot):

| Chatwoot-Ereignis | Wirkung in der App |
|---|---|
| `message_created`, outgoing, Absender = Mitarbeiter·in, nicht privat | Gespräch → `team_active` (KI verstummt, laufende Antwort wird verworfen) |
| `message_created`, outgoing, Absender = unser Bot | ignoriert (Echo) |
| `conversation_status_changed` → `resolved` | Gespräch → `closed`, geplante Erinnerungen storniert |
| `conversation_status_changed` → `pending` | zurück an die Assistenz (`ai_active`) |
| `conversation_status_changed` → `open` (nicht durch unsere Übergabe) | Übernahme (`team_active`) |

Umgesetzt in `src/server/chatwoot/` (Einordnung, Signatur, Client, Outbox, Webhook) und Migration
`20261104110000_chatwoot_channels.sql`; lokal Ende-zu-Ende gegen Chatwoot 4.19.1 geprüft (`scripts/chatwoot-smoke.ts`).

**Antworten an Kund·innen werden nie aus Budgetgründen gestoppt.** Budgetgrenzen betreffen nur
Marketing (Kampagnen/Reaktivierung). Das technische Tageslimit für Modellaufrufe führt zur
Übergabe ans Team, nicht zum Schweigen.

## 4. Tool-Layer und MCP

- `src/tools/` enthält **einen** Satz Werkzeuge mit strikten Zod-Schemas (keine zusätzlichen Felder).
  Studio-, Kontakt- und Gesprächs-IDs des laufenden Gesprächs kommen aus dem Serverkontext.
- Die Engine ruft die Werkzeuge direkt auf (Gesprächskontext). `/api/mcp` (Streamable HTTP, zustandslos)
  stellt die studio-weiten Werkzeuge bereit (Studiokontext aus dem Token). Keine separaten MCP-Server.
- Gruppen: Chatwoot (antworten, labeln, übergeben), CRM (Kunden, Besuche, Termine), Wissen & Regeln,
  Einwilligungen/Abmeldungen, Budget.
- Schreibende MCP-Werkzeuge, die Nachrichten auslösen, respektieren dieselben Regeln wie die Engine
  (Abmeldung, Einwilligung, Demo-Modus = kein echter Versand).
- Umsetzung: `src/tools/schemas.ts` + `src/tools/conversation/` (Engine), `src/tools/studio/` (MCP),
  `src/server/mcp/` (JSON-RPC, Token-Auth), Tabelle `mcp_tokens` (Hash, Scopes `read`/`write`, Widerruf).
  Eigene schlanke MCP-Implementierung (initialize, ping, tools/list, tools/call), da zustandslos.

## 5. CRM-Adapter

`CrmProvider` (src/server/crm) kapselt Kunden, Besuche, Termine und Verfügbarkeiten.
- `internal`: eigener Kalender aus dem Prototyp (Supabase, `SchedulingProvider`, Exclusion Constraint).
- `magicline`: Stub mit deterministischen Mock-Daten, bis API-Zugang vorliegt (`MAGICLINE_*`).
Pro Studio wählbar (`studios.crm_provider`).

## 6. Sprachmodell

`ModelAdapter` mit drei Implementierungen: deterministischer Mock (Standard, ohne Freigabe immer aktiv),
Anthropic Claude Haiku (Standard für den Echtbetrieb), OpenAI (Alternative). Ein echtes Modell wird nur
im Connected-Modus und nach ausdrücklicher Freigabe (`*_PROCESSING_TERMS_CONFIRMED=true`) aktiviert.

## 7. Tarife, Budgets, Kampagnen

- Tarife (`plans`) und Abos (`studio_subscriptions`) liegen in der DB: Start 249 €/Monat (Budget 60 €),
  Pro 449 €/Monat (Budget 150 €), Ketten −20 % je weiterem Studio. Funktionsumfang je Tarif als Feature-Liste.
- Nutzung (`usage_events` mit Kosten in Cent) wird gegen das inkludierte Budget gerechnet.
  Ab 80 % und 100 % Warnung an Inhaber·in; danach je nach Einstellung Marketing stoppen oder nach Verbrauch abrechnen.
- Reaktivierung/Excel-Import: nur mit dokumentierter Einwilligung, höchstens eine Marketing-Nachricht
  pro Person und Quartal (DB-Constraint), Versand in kleinen Paketen durch den Scheduler, nur über
  freigegebene WhatsApp-Vorlagen.
- Umsetzung: Migration `20261104130000_campaigns_budgets.sql` (Tabellen + `campaign_claim_batch` prüft Einwilligung,
  Abmeldung, Telefonnummer und Quartalssperre atomar), `src/domain/pricing.ts`, `src/domain/contact-import.ts`,
  `src/server/campaigns/*`, `src/server/billing/budget.ts`, Scheduler-Jobs `campaigns` (ein Paket je Takt) und `budget`.

## 8. Deployment

`deploy/docker-compose.yml`: Chatwoot (rails, sidekiq), Postgres (pgvector), Redis, Tresen-App
(Next.js standalone), Caddy (automatisches HTTPS), Cron-Container (Scheduler-Aufrufe), Backup-Container
(nächtlicher `pg_dump` der Chatwoot-DB mit Rotation). Supabase bleibt in der Cloud (EU).
Lokal: `deploy/docker-compose.local.yml` + `scripts/dev-up.sh`.

## 9. Was bleibt, was ersetzt wird (Analyse des Prototyps)

| Bereich | Entscheidung |
|---|---|
| Engine (`src/server/assistant`, `src/assistant`), Regeln, Gesundheitsfilter, Ausgabe-Filter | bleibt, wird an Tool-Layer und Outbox angeschlossen |
| Buchung (Exclusion Constraint, Idempotenz, `SchedulingProvider`) | bleibt als CRM-Adapter „intern“ |
| Einwilligung/Abmeldung, genau eine Erinnerung, Datenschutz (Export, Anonymisierung, Aufbewahrung) | bleibt |
| Eigene Inbox, Simulator, Team-Antworten in der App | ersetzt durch Chatwoot; bleibt nur als **Testchat** (Demo/Onboarding) und schreibgeschütztes Protokoll |
| WhatsApp-Webhook `api/webhooks/whatsapp` | entfällt – WhatsApp läuft über Chatwoot |
| Kraftwerk-/Mia-Branding, Studio-Texte im Code | ersetzt durch Studio-Einstellungen und generische Seed-Daten |

## 10. Oberfläche für Studio-Inhaber·innen

Leitprinzip: so einfach wie möglich, eine klare Aktion pro Bildschirm, Details erst auf Klick, überall „du“.
Navigation: **Start · Gespräche · Termine · Kontakte · Kunden zurückholen · Assistentin · Einstellungen**
(alte Pfade leiten per 307 weiter, `next.config.ts`). Statusfarben: genau vier (grün Assistentin, orange wartet auf dich,
blau beim Team, grau abgeschlossen). Technische Felder (Chatwoot-IDs, Tokens, MCP, Modell) nur unter
Einstellungen → Erweitert.

**Kanäle ohne Technik:** Beim Anlegen eines Studios erzeugt `provisionChatwoot` Account, Inhaber·in, Agent Bot,
einen Einrichtungs-Nutzer (Account-Admin; der Platform-Token selbst darf keine Inboxen/Teams anlegen) und das Team
„Empfang“. `getChannelState` gleicht höchstens einmal pro Minute die Inboxen ab (Status je Kanal) und weist neuen
Inboxen die Assistenz zu; `connectWebChat` legt den Website-Chat an und liefert den Einbettungscode.

## 11. Wo was liegt (Code-Landkarte)

| Bereich | Pfad |
|---|---|
| Assistenz-Engine, Modelladapter | `src/server/assistant/` (engine, anthropic-model, openai-model), `src/assistant/` (runner, prompt, mock) |
| Werkzeuge (Engine + MCP) | `src/tools/` (schemas, conversation/, studio/) · MCP: `src/server/mcp/`, `src/app/api/mcp` |
| Chatwoot | `src/server/chatwoot/` (payload, signature, client, links, outbox, webhook, platform, channels) · `src/app/api/channels/chatwoot/[token]` |
| CRM | `src/server/crm/` (internal, magicline) · Kalender: `src/server/scheduling/` |
| Kampagnen & Budget | `src/server/campaigns/`, `src/server/billing/` (budget, stripe), `src/domain/pricing.ts`, `src/domain/contact-import.ts` |
| Scheduler | `src/server/scheduler/` · `src/app/api/cron/tick` (Jobs: followups, outbox, campaigns, budget) |
| Onboarding | `src/server/onboarding/`, `src/app/registrieren`, `src/app/onboarding` (4 Schritte) |
| Oberfläche | `src/app/(app)/{start,gespraeche,termine,kontakte,zurueckholen,assistentin,einstellungen}`, `src/components/` |
| Datenbank | `supabase/migrations/` (RLS auf allen Tabellen; Kanal-/Kampagnenfunktionen nur Service-Rolle) |
| Betrieb | `deploy/` (Compose, Caddy, Dockerfile, Branding), `scripts/` (dev-up, backup, cron, smoke) |

## 12. Tests

| Ebene | Umfang |
|---|---|
| Unit (`tests/unit`) | Stimme/Texte, Werkzeug-Schemas, Chatwoot-Einordnung/Signatur/Client, Verschlüsselung, Anthropic-Übersetzung, MCP-Protokoll, Preise/Quartal/Budget, Import, Kennzahlen |
| DB (`tests/db`, echtes lokales Supabase) | RLS für jede Tabelle, Mandantentrennung, Engine, Buchung (parallel), Webhook-Fluss, Outbox, Kampagnenregeln, Stripe-Ereignisse, Onboarding, MCP-Werkzeuge |
| E2E (`e2e`, Playwright) | Demo-Szenarien, Barrierefreiheit (axe), Mobil, Kanäle/MCP über HTTP, Kampagnen, Registrierung, Dashboard, Pilot-Fluss über den Webhook |
| Manuell gegen Chatwoot 4.19.1 | `scripts/chatwoot-smoke.ts` (Antwort, Übergabe, HMAC) |
