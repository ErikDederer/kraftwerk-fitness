# Architektur – Tresen AI

Tresen AI ist eine mandantenfähige KI-Rezeption für Dienstleister (SaaS, Domain tresen.ai) – von Friseur und Restaurant über Hotel und Verleih bis Handwerk.
Kund·innen schreiben über WhatsApp, Instagram, Facebook Messenger oder das Website-Widget;
die Assistenz beantwortet Fragen aus dem hinterlegten Wissen, bucht Termine, Tische und Zimmer oder nimmt Anfragen auf,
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
                        Supabase Pro (EU) – unsere Daten, RLS je business_id
```

| Baustein | Verantwortung | Nicht zuständig für |
|---|---|---|
| **Chatwoot CE** (offizielles Image `chatwoot/chatwoot:*-ce`, unverändert) | Kanäle (WhatsApp Cloud API, Instagram, Messenger, Widget), Inbox, Login/Rollen der Mitarbeitenden, ein Account pro Betrieb | Wissen, Regeln, Buchungen, Einwilligungen, Kampagnen, Abrechnung |
| **Tresen-App** (dieses Repo) | Gehirn (Engine + Tools), Verwaltung (Admin), MCP-Endpunkt, Scheduler, Onboarding, Abos | Darstellung von Gesprächen für das Team (macht Chatwoot) |
| **Supabase** | Betriebe, Branchenpakete, Tarife, Kontakte-Spiegel, Gesprächszustand, Buchungen, Einwilligungen, Abmeldungen, Budgets, Wissen, Audit | Kanal-Zugangsdaten von Meta (liegen in Chatwoot) |

### Lizenz- und Markenregeln für Chatwoot
- Nur das CE-Image (enthält keinen `enterprise/`-Ordner). Kein Captain, kein SSO, keine Enterprise-Features.
- Kein Fork. Anbindung ausschließlich über Application-/Platform-API, Webhooks und Agent Bot.
- Kein Chatwoot-Name/-Logo in unserer Oberfläche. In der Chatwoot-Instanz werden Name und Logo über
  Installationseinstellungen/Umgebungsvariablen und von Caddy ausgelieferte eigene Logo-Dateien ersetzt
  (siehe `deploy/`). LICENSE-Hinweise von Chatwoot bleiben unangetastet.

## 2. Mandantentrennung

- Jede fachliche Tabelle trägt `business_id`; Fremdschlüssel innerhalb eines Betriebs sind zusammengesetzt
  `(business_id, id)`. RLS auf allen Tabellen; Zugriff nur über `staff_memberships` (Rollen owner/admin/staff).
- Alles Betriebsspezifische (Name, Name der Assistenz, Anrede, Wissen, Regeln, Leistungen, Ressourcen,
  Tarif, Budgetregel, Kanäle) liegt in der Datenbank – nichts ist im Code auf einen Betrieb zugeschnitten.
- Zuordnung Betrieb ↔ Chatwoot: `chatwoot_links` (Account-ID, Inbox-IDs, Agent-Bot-ID, verschlüsselter
  Bot-Token, Hash des Webhook-Tokens, Team-ID für Übergaben). Kontakte und Gespräche speichern
  `chatwoot_contact_id` bzw. `chatwoot_conversation_id`.
- Eingehende Webhooks werden **ausschließlich** über das Webhook-Token in der URL einem Betrieb zugeordnet;
  die im Payload genannte Account-ID muss dazu passen, sonst wird verworfen.
- MCP-Zugriffe authentifizieren sich mit einem Token pro Betrieb (`mcp_tokens`, nur Hash gespeichert);
  der Betrieb ergibt sich aus dem Token, nie aus Tool-Argumenten.

## 3. Datenfluss einer Nachricht

```
1  Kundin schreibt per WhatsApp ─► Meta ─► Chatwoot (Inbox des Betriebs, Status „pending“, Agent Bot aktiv)
2  Chatwoot ─► POST https://app.<domain>/api/channels/chatwoot/<webhook-token>   (event=message_created, incoming)
   (öffentliche URL über Caddy – Chatwoots SSRF-Schutz bleibt aktiv)
3  App: Token → Betrieb; optional HMAC-Prüfung (X-Chatwoot-Signature über "<timestamp>.<body>")
4  App: Kontakt + Gespräch per chatwoot_*_id finden oder anlegen (Upsert, betriebsgebunden)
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
  Betriebs-, Kontakt- und Gesprächs-IDs des laufenden Gesprächs kommen aus dem Serverkontext.
- Die Engine ruft die Werkzeuge direkt auf (Gesprächskontext). `/api/mcp` (Streamable HTTP, zustandslos)
  stellt die betriebsweiten Werkzeuge bereit (Betriebskontext aus dem Token). Keine separaten MCP-Server.
- Gruppen: Chatwoot (antworten, labeln, übergeben), CRM (Kunden, Besuche, Termine), Wissen & Regeln,
  Einwilligungen/Abmeldungen, Budget.
- Schreibende MCP-Werkzeuge, die Nachrichten auslösen, respektieren dieselben Regeln wie die Engine
  (Abmeldung, Einwilligung, Demo-Modus = kein echter Versand).
- Umsetzung: `src/tools/schemas.ts` + `src/tools/conversation/` (Engine), `src/tools/business/` (MCP),
  `src/server/mcp/` (JSON-RPC, Token-Auth), Tabelle `mcp_tokens` (Hash, Scopes `read`/`write`, Widerruf).
  Eigene schlanke MCP-Implementierung (initialize, ping, tools/list, tools/call), da zustandslos.

## 5. CRM-Adapter

`CrmProvider` (src/server/crm) kapselt Kunden, Besuche, Termine und Verfügbarkeiten.
- `internal`: eigener Kalender aus dem Prototyp (Supabase, `SchedulingProvider`, Exclusion Constraint).
- `magicline`: Stub mit deterministischen Mock-Daten, bis API-Zugang vorliegt (`MAGICLINE_*`).
Pro Betrieb wählbar (`businesses.crm_provider`).

## 6. Sprachmodell

`ModelAdapter` mit drei Implementierungen: deterministischer Mock (Standard, ohne Freigabe immer aktiv),
Anthropic Claude Haiku (Standard für den Echtbetrieb), OpenAI (Alternative). Ein echtes Modell wird nur
im Connected-Modus und nach ausdrücklicher Freigabe (`*_PROCESSING_TERMS_CONFIRMED=true`) aktiviert.

## 7. Tarife, Budgets, Kampagnen

- Tarife (`plans`) und Abos (`business_subscriptions`) liegen in der DB: Start 249 €/Monat (Budget 60 €),
  Pro 449 €/Monat (Budget 150 €), Ketten −20 % je weiterem Betrieb. Funktionsumfang je Tarif als Feature-Liste.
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
| Kraftwerk-/Mia-Branding, Betriebstexte im Code | ersetzt durch Betriebseinstellungen und generische Seed-Daten |

## 10. Oberfläche für Inhaber·innen

Leitprinzip: so einfach wie möglich, eine klare Aktion pro Bildschirm, Details erst auf Klick, überall „du“.
Navigation: **Start · Gespräche · Termine · Ressourcen · Kontakte · Kunden zurückholen · Assistentin · Einstellungen** – die Begriffe kommen aus dem Wörterbuch der Branche (Hotel: Buchungen · Zimmer · Gäste; Handwerk: Anfragen, ohne Ressourcen)
(alte Pfade leiten per 307 weiter, `next.config.ts`). Statusfarben: genau vier (grün Assistentin, orange wartet auf dich,
blau beim Team, grau abgeschlossen). Technische Felder (Chatwoot-IDs, Tokens, MCP, Modell) nur unter
Einstellungen → Erweitert.

**Kanäle ohne Technik:** Beim Anlegen eines Betriebs erzeugt `provisionChatwoot` Account, Inhaber·in, Agent Bot,
einen Einrichtungs-Nutzer (Account-Admin; der Platform-Token selbst darf keine Inboxen/Teams anlegen) und das Team
„Empfang“. `getChannelState` gleicht höchstens einmal pro Minute die Inboxen ab (Status je Kanal) und weist neuen
Inboxen die Assistenz zu; `connectWebChat` legt den Website-Chat an und liefert den Einbettungscode.

## 11. Wo was liegt (Code-Landkarte)

| Bereich | Pfad |
|---|---|
| Assistenz-Engine, Modelladapter | `src/server/assistant/` (engine, anthropic-model, openai-model), `src/assistant/` (runner, prompt, mock) |
| Werkzeuge (Engine + MCP) | `src/tools/` (schemas, conversation/, business/) · MCP: `src/server/mcp/`, `src/app/api/mcp` |
| Chatwoot | `src/server/chatwoot/` (payload, signature, client, links, outbox, webhook, platform, channels) · `src/app/api/channels/chatwoot/[token]` |
| CRM | `src/server/crm/` (internal, magicline) · Kalender: `src/server/scheduling/` |
| Branchen | `scripts/branch-packages/catalog.ts` (Quelle) → `pnpm branches:sql` → Migration; `src/domain/branches.ts`, `branch-schema.ts`, `src/server/branches.ts` |
| Buchungsmodelle | Slot: `src/domain/slots.ts`, `book_slot` · Stay: `src/domain/stays.ts`, `book_stay`, `src/components/occupancy/` · Lead: `src/domain/leads.ts`, `create_inquiry`, `src/components/inquiries/` |
| Öffentliche Seiten | `src/app/page.tsx`, `src/app/[branche]/`, `src/components/marketing/`, `src/domain/landing.ts`, `sitemap.ts`, `robots.ts` |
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
| DB (`tests/db`, echtes lokales Supabase) | RLS für jede Tabelle, jedes Branchenpaket bis zur Buchung/Anfrage (Slot, Stay, Lead), Kontextfenster und Zusammenfassung, Mandantentrennung, Engine, Buchung (parallel), Webhook-Fluss, Outbox, Kampagnenregeln, Stripe-Ereignisse, Onboarding, MCP-Werkzeuge |
| E2E (`e2e`, Playwright) | Demo-Szenarien je Buchungsmodell (Restaurant, Hotel, Handwerk, externer Link), 14 Landingpages, Lasttest (Large-Seed), Barrierefreiheit (axe), Mobil, Kanäle/MCP über HTTP, Kampagnen, Registrierung, Dashboard, Pilot-Fluss über den Webhook |
| Manuell gegen Chatwoot 4.19.1 | `scripts/chatwoot-smoke.ts` (Antwort, Übergabe, HMAC) |

## 13. Branchen und Buchungsmodelle

**Grundsatz:** Was sich zwischen Branchen unterscheidet, sind Daten – der Code kennt keine Branchenbegriffe.
Ein Branchenpaket (`branch_packages`, öffentlich lesbar, nur per Migration änderbar) enthält:

| Feld | Wirkung |
|---|---|
| `booking_model` | `slot`, `stay` oder `lead` – bestimmt Werkzeuge, Seite „Termine“ und Kennzahlen |
| `vocabulary` | Wörterbuch für Navigation, Seiten, Systemprompt (Termin/Tisch/Zimmer, Kund·in/Gast, buchen/reservieren …) |
| `questionnaire` | Fragebogen „Über deinen Betrieb“ = Wissensthemen der Assistentin, mit Beispielantworten |
| `services`, `resources` | Startwerte bei der Registrierung (Leistungen mit Dauer und max. Personen; Ressourcen mit Art und Plätzen) |
| `lead_fields` | Angaben einer Anfrage im Lead-Modell (Pflicht/optional) |
| `templates`, `suggestions`, `kpis`, `features` | Vorlagen (Begrüßung, Erinnerung, Zurückholen), Beispiele für den Testchat, Kennzahlen, Schalter (z. B. `membership_flow` nur Fitness) |
| `landing_slug`, `landing` | öffentliche Unterseite (Schmerzpunkte, Lösung, Beispiel-Chat, Metadaten) |

`businesses.branch_code` verweist auf das Paket (nur die Service-Rolle darf es ändern).

### Die drei Buchungsmodelle

| | Slot | Stay | Lead |
|---|---|---|---|
| Beispiele | Fitness, Friseur, Kosmetik, Tattoo, Werkstatt, Fahrschule, Kurse, Restaurant, Escape Room | Hotel, Pension, Ferienwohnung, Camping, Autovermietung, Verleih | Handwerk, Reinigung, Immobilien, Autohandel |
| Gebucht wird | Zeitfenster + Ressource + Personen | Datumsbereich + Einheit + Personen | nichts – eine Anfrage entsteht |
| Werkzeuge | `find_availability` → `select_slot` → `create_booking` | `find_stay` → `select_slot` → `create_booking` | `create_inquiry` |
| Datenbank | `book_slot` → `bookings` (`kind = slot`) | `book_stay` → `bookings` (`kind = stay`) | `create_inquiry` → `inquiries` |
| Seite „Termine“ | Wochenraster je Ressource | Belegungsplan über 14 Tage | Anfragen (Neu · In Arbeit · Erledigt) |
| Ressourcen | exklusiv (Fachkraft, Tisch: Personen ≤ Plätze) oder geteilt (Kurs: Summe ≤ Plätze); Wochenzeiten | Einheit mit Personenzahl; ohne Wochenzeiten | keine |

- **Ein Überschneidungsschutz für alles:** Termine und Aufenthalte liegen in `bookings`; ein Exclusion Constraint über
  Ressource und Zeitraum verhindert Doppelbelegung. Übernachtungen laufen von 15 Uhr (Anreise) bis 11 Uhr (Abreise),
  damit der Abreisetag neu belegt werden kann; Fahrzeuge und Boote werden tageweise gebucht (8–20 Uhr).
- **Externer Buchungslink** (`businesses.external_booking_url`): Betriebe mit eigener Buchungssoftware. Die Assistentin
  bekommt statt der Buchungswerkzeuge `get_booking_link` und verschickt den Link als eigene Nachricht.
- **Sicherheitsgrenzen bleiben beim Server:** IDs kommen nie aus Modellargumenten; `create_booking` verlangt die
  ausdrückliche Zustimmung in der aktuellen Kundennachricht; Anfragen sind idempotent und auf 3 je Gespräch und Tag begrenzt;
  Name und Telefonnummer einer Anfrage ergänzt der Server – das Modell erfährt nur, dass sie bekannt sind.

### Kontext für lange Gespräche

Das Modell erhält die letzten N Nachrichten (`ASSISTANT_MAX_HISTORY_MESSAGES`, Standard 12) und `conversations.summary`,
eine nach jeder Antwort fortgeschriebene Zusammenfassung des Früheren. Nachrichten mit möglicher Gesundheitsangabe
werden nie mitgeschickt (Platzhalter). Details und Messwerte: `pnpm perf:explain`.

### Eine neue Branche anlegen

1. In `scripts/branch-packages/catalog.ts` ein Paket ergänzen (Buchungsmodell, Wörterbuch, Fragebogen mit Beispielen,
   Leistungen, Ressourcen, Vorlagen; optional Landing-Inhalte).
2. `pnpm branches:sql` erzeugt das SQL; als **neue** Migration einspielen (bestehende Migrationen nie ändern).
3. `pnpm test:db` – die Tests `slot-packages`, `stay` und `inquiries` prüfen jedes Paket seines Modells automatisch
   von der Selbstregistrierung bis zur Buchung bzw. Anfrage.
4. Neue Unterseite? Slug in `src/domain/landing.ts` (`LANDING_SLUGS`) ergänzen – ein Test hält Liste und Pakete synchron.

Bewusst nicht enthalten: Medizin und Physiotherapie (Gesundheitsdaten).

## 14. Konnektoren (externe Anbindungen)

Jede Anbindung folgt demselben Aufbau – damit für den Echtbetrieb nur noch Zugangsdaten fehlen:

| Baustein | Ort | Aufgabe |
|---|---|---|
| HTTP-Client | `src/server/connectors/http.ts` | Zeitlimit, Wiederholungen mit Backoff bei 429/5xx (beachtet `Retry-After`), keine Wiederholung bei 4xx; Fehlerarten (`auth`, `rate_limit`, `timeout`, `server`, `client`, `network`, `invalid_response`) → je ein verständlicher Satz. Antwortinhalte des Anbieters werden nie protokolliert |
| Speicher | `src/server/connectors/store.ts`, Tabelle `connections` | je Betrieb und Anbieter: Status, verschlüsselte Zugangsdaten (AES-256-GCM, `APP_ENCRYPTION_KEY`), letzte Synchronisierung, letzter Fehler. Über die API ist das Geheimnis für niemanden lesbar; „Trennen“ löscht es sofort |
| Verzeichnis | `src/server/connectors/registry.ts` | welche Anbindungen es gibt, für welche Branchen, und ob die Server-Voraussetzungen gesetzt sind; liefert die Karte Einstellungen → Verbindungen |
| Vertragstests | `tests/support/fixtures.ts`, `tests/fixtures/<anbieter>/` | Beispielantworten aus der offiziellen Doku, Fake-`fetch` mit Aufzeichnung; je Adapter Erfolg, Fehler, Rate-Limit, Zeitüberschreitung – ohne Netz |

Zwei Arten: **Dienste von Tresen** (Sprachmodell, Zahlung, E-Mail – Zustand aus der Server-Konfiguration) und
**Anbindungen je Betrieb** (Kalender, Branchensoftware – Zustand aus `connections`). Fehlt etwas, steht in der Karte ein Satz
(„schalten wir gerade frei“) – es gibt keinen stillen Ersatz.

### Kalender (Aufgabe 44)

| Richtung | Umsetzung |
|---|---|
| Kalender → Tresen | `externalBusy` fragt beim Suchen freier Zeiten die belegten Zeiten ab (Google `freeBusy.query`, Microsoft `calendarView`) und blockiert damit die Ressource(n) – alle oder die eine, für die die Verbindung gilt |
| Tresen → Kalender | Scheduler-Job `calendar`: bestätigte Buchungen seit dem Verbinden eintragen, abgesagte entfernen. Die Buchungs-ID ist beim Anbieter der Schlüssel gegen Dubletten. Testbuchungen nie |
| Nur lesen | Kalender-Abo (iCal) unter `/api/ical/<token>.ics` – geheime, widerrufbare Adresse; gespeichert ist nur der Hash |

OAuth: `/api/connect/<anbieter>/start` → Zustimmung beim Anbieter → `/callback`. Der `state` ist signiert (Betrieb, Person, Anbieter,
10 Minuten) und an ein Cookie gebunden; Tokens liegen verschlüsselt in `connections`. Je Betrieb ist ein Kalender verbunden.
Code: `src/server/calendar/` (google, microsoft, index, oauth-state), `src/domain/ical.ts`.

## 15. Nachrichten, die der Betrieb von sich aus schickt

Terminerinnerung, Wartelisten-Angebot und Bewertungsbitte laufen über **eine** Datenbankfunktion
(`deliver_proactive_message`): nie nach Abmeldung; in Messenger-Kanälen freie Nachrichten nur innerhalb von
24 Stunden nach der letzten Nachricht der Kundin, sonst nur mit freigegebener Hinweis-Vorlage (WhatsApp), sonst gar
nicht. Die fachlichen Funktionen (`send_booking_reminder`, `offer_waitlist_slot`, `send_review_request`) prüfen
zusätzlich ihre eigenen Regeln (höchstens eine je Buchung, Einwilligung, Reservierung) – jeweils atomar. Der
Scheduler bereitet nur vor (Texte, Vorlage), entscheidet aber nichts.

## 16. Sprache, Öffnungszeiten, Präsentationsmodus

- **Sprache:** `src/domain/language.ts` erkennt sieben Sprachen ohne Modell und speichert sie am Gespräch
  (`conversations.language`). Feste Servertexte liegen übersetzt in `src/domain/voice.ts`; Abmeldung, Ja/Nein und
  Gesundheitsangaben erkennt `src/domain/intents.ts` in allen Sprachen. Das Modell bekommt die Sprache im Kontext.
- **Öffnungszeiten:** `src/domain/opening.ts` rechnet aus Zeiten, Bundesland und geschlossenen Tagen, ob gerade
  geöffnet ist und wann wieder – ohne Datenbank. Übergabetexte und die Auskunft zu Öffnungszeiten nutzen das.
- **Präsentationsmodus:** Cookie je Sitzung; die Abfragen in `src/server/queries/*` ersetzen Namen durch stabile
  neutrale Bezeichnungen und blenden Telefonnummern und Adressen auch in Nachrichtentexten aus
  (`src/domain/presentation.ts`). Gespeichert wird nichts verändert.

## 17. Betrieb

- **Logs:** `src/server/log.ts` (JSON-Zeilen ohne personenbezogene Daten), Fehlerberichte optional über
  `src/server/sentry.ts`, unbehandelte Fehler über `src/instrumentation.ts`.
- **Healthcheck:** `src/server/health.ts` prüft Datenbank, Team-Inbox und Redis einzeln.
- **Rate-Limits:** `src/server/rate-limit.ts` – Redis, sonst Speicher der Instanz.
- **Zwei-Faktor-Anmeldung:** Supabase Auth (TOTP); durchgesetzt in `private.session_ok()` innerhalb der
  Zugehörigkeitsprüfungen, auf denen alle Richtlinien aufbauen.
- **Sicherung:** `scripts/backup-app-db.sh`, `scripts/restore-app-db.sh`, Probe mit `pnpm backup:check`.
- **Umgebungen:** Demo (`APP_MODE=demo`), öffentliche Demo (`PUBLIC_DEMO=true`, `render.yaml`), Testumgebung
  (`APP_STAGE=staging`, `docs/STAGING.md`), Echtbetrieb.

