# Aufgaben – Tresen AI

Prozess: Jede Aufgabe = eigener Branch vom aktuellen `dev`, PR nach `dev`, CI grün, Squash-Merge.
`main` bleibt unverändert. Diese Datei ist die einzige Wahrheit über den Fortschritt.
Was menschliches Handeln braucht, steht in [HANDOFF.md](HANDOFF.md); die Zielarchitektur in
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

Status: ⏳ offen · 🚧 in Arbeit · ✅ in `dev` gemergt · ⛔ blockiert (siehe HANDOFF.md)

**Stand:** Produktplan 9–16 vollständig in `dev`. Offen sind nur menschliche Schritte (Zugänge, Verträge, Entscheidungen) – geordnet in HANDOFF.md → „Go-Live-Reihenfolge“.

## Produktplan

| # | Branch | Inhalt | Status | PR |
|---|--------|--------|--------|----|
| 0 | `docs/product-plan` | Analyse, ARCHITECTURE.md, Produktplan, HANDOFF.md, Aufräumen | ✅ | [#9](https://github.com/ErikDederer/kraftwerk-fitness/pull/9) |
| – | `fix/next-security-upgrade` | Next.js 16.4.5 (kritische RCE-Advisories), transitive Sicherheitsupdates | ✅ | [#10](https://github.com/ErikDederer/kraftwerk-fitness/pull/10) |
| 9 | `feat/rebrand-multitenancy` | Rebranding Tresen AI, Studio-Einstellungen, generische Seed-Daten, Studio-Wechsel | ✅ | [#11](https://github.com/ErikDederer/kraftwerk-fitness/pull/11) |
| 10 | `chore/infrastructure` | docker-compose (Chatwoot CE, App, Caddy, Cron, Backup), lokales Setup | ✅ | [#12](https://github.com/ErikDederer/kraftwerk-fitness/pull/12) |
| 11 | `feat/chatwoot-channels` | Chatwoot-Webhook → Engine → Antwort, Outbox, Übergabe ans Team, Studio ↔ Account | ✅ | [#13](https://github.com/ErikDederer/kraftwerk-fitness/pull/13) |
| 12 | `feat/tool-layer-mcp` | Tool-Layer `src/tools`, MCP-Endpunkt `/api/mcp`, `CrmProvider` (Magicline-Stub, intern), Claude-Adapter | ✅ | [#14](https://github.com/ErikDederer/kraftwerk-fitness/pull/14) |
| 13 | `feat/campaigns-budgets` | Tarife, Budgets, Vorlagen, Excel-Import, Reaktivierung, Scheduler | ✅ | [#15](https://github.com/ErikDederer/kraftwerk-fitness/pull/15) |
| 14 | `feat/self-service-onboarding` | Registrierung, Studio anlegen, Kanäle verbinden, Wissen, Testchat, Stripe-Abos | ✅ | [#16](https://github.com/ErikDederer/kraftwerk-fitness/pull/16) |
| 15 | `feat/dashboard-landing` | Kennzahlen, WhatsApp-Ersparnis, Demo-Modus, Landingpage | ✅ | [#17](https://github.com/ErikDederer/kraftwerk-fitness/pull/17) |
| 16 | `test/pilot-readiness` | E2E-Szenarien, Doku, Pilot-Checkliste, Trainer-Zeiten-Editor | ✅ | [#18](https://github.com/ErikDederer/kraftwerk-fitness/pull/18) |

## Prototyp (abgeschlossen)

| # | Branch | Inhalt | Status | PR |
|---|--------|--------|--------|----|
| 1 | `chore/project-foundation` | Next.js-Gerüst, Design-System, Env-Validierung, CI | ✅ | [#1](https://github.com/ErikDederer/kraftwerk-fitness/pull/1) |
| 2 | `feat/supabase-auth` | Schema, Migrationen, Seed, Login, Rollen, RLS + Isolationstests | ✅ | [#2](https://github.com/ErikDederer/kraftwerk-fitness/pull/2) |
| 3 | `feat/inbox-demo` | Nachrichten, Kundenkarte, Simulator, Assistenz-Kern, Übergabe ans Team, Abmeldung | ✅ | [#3](https://github.com/ErikDederer/kraftwerk-fitness/pull/3) |
| 4 | `feat/trainer-booking` | Kalender, Verfügbarkeit, atomare Buchung (Exclusion Constraint, Idempotenz) | ✅ | [#4](https://github.com/ErikDederer/kraftwerk-fitness/pull/4) |
| 5 | `feat/membership-followup` | Mitgliedschaftslink, Demo-Abschluss, genau eine Erinnerung | ✅ | [#5](https://github.com/ErikDederer/kraftwerk-fitness/pull/5) |
| 6 | `feat/assistant-integration` | Wissen & Regeln, Übersicht, OpenAI-Adapter (serverseitig), Tool-Grenzen | ✅ | [#6](https://github.com/ErikDederer/kraftwerk-fitness/pull/6) |
| 7 | `feat/privacy-controls` | Berechtigungen, Export, Löschung/Anonymisierung, Aufbewahrungsfristen, Doku | ✅ | [#7](https://github.com/ErikDederer/kraftwerk-fitness/pull/7) |
| 8 | `test/demo-readiness` | E2E-Szenarien, Barrierefreiheit, Mobil, SchedulingProvider, Demo-Reset, DEMO.md | ✅ | [#8](https://github.com/ErikDederer/kraftwerk-fitness/pull/8) |

## Definition of Done (alle Aufgaben)

- Lint, TypeScript, Unit-Tests, Production-Build grün (lokal und CI)
- DB-Tests (Supabase lokal) grün; **RLS-Tests für jede neue Tabelle**
- Keine Secrets, keine echten personenbezogenen Daten; `scripts/check-secrets.sh --staged` vor jedem Commit
- Autorisierung und RLS für jede neue Datenoperation
- UI-Texte und Doku auf Deutsch
- TASKS.md und ggf. HANDOFF.md aktualisiert

## Akzeptanzkriterien

### 0. Produktplan
- docs/ARCHITECTURE.md (Zielbild, Datenfluss einer Nachricht, Abgrenzung Chatwoot ↔ App ↔ Supabase)
- TASKS.md mit Aufgaben 9–16, HANDOFF.md angelegt, doppelte macOS-Dateien entfernt

### 9. Rebranding & Mandantenfähigkeit
- Produktname „Tresen AI“ in App, Metadaten, Paketname, Doku; keine Erwähnung von Kraftwerk/Easy Fitness mehr im Code
- Studio-Einstellungen in der DB: Name, Name der Assistenz, Anrede (du/Sie), Slug; Engine, Erinnerung, Systemtexte und UI nutzen diese Werte
- Seed-Daten generisch (fiktives „Demo-Studio“), zweites Demo-Studio zur Sichtbarkeit der Mandantentrennung
- Mitarbeitende mit mehreren Studios können das aktive Studio wechseln (nur eigene Mitgliedschaften)
- RLS-Tests für geänderte Spalten/Rechte; bestehende Tests bleiben grün

### 10. Infrastruktur
- `deploy/docker-compose.yml`: Chatwoot CE (rails + sidekiq, festes `*-ce`-Tag), Postgres (pgvector), Redis, App (standalone), Caddy (HTTPS), Cron, Backup
- `deploy/.env.example` ohne Werte, `deploy/Caddyfile`, App-`Dockerfile`, `scripts/backup-chatwoot.sh` (pg_dump, Rotation)
- Lokales Setup (`deploy/docker-compose.local.yml`, `scripts/dev-up.sh`), Doku `deploy/README.md`
- Healthcheck-Route `/api/health`; Compose-Datei per `docker compose config` validiert (CI)

### 11. Kanäle über Chatwoot
- Tabelle `chatwoot_links` (Studio ↔ Account/Inboxen/Bot/Team), verschlüsselter Bot-Token, Webhook-Token nur als Hash; RLS-Tests
- `POST /api/channels/chatwoot/[token]`: Token → Studio, Account-Abgleich, optionale HMAC-Prüfung, Deduplizierung, Antwort sofort, Verarbeitung im Hintergrund
- Kontakte/Gespräche werden per Chatwoot-ID gespiegelt; Kanal (whatsapp/instagram/facebook/web) gespeichert
- Outbox: Assistenz-Antworten werden über die Chatwoot-API zugestellt (`delivery_status`), Fehler werden erneut versucht
- Übergabe: Status „open“, Label, Team-Zuweisung, private Notiz; Team-Antwort in Chatwoot → KI verstummt; „resolved“ → abgeschlossen; „pending“ → zurück an die KI
- Ohne Chatwoot-Konfiguration: klare Meldung in der Verwaltung, Demo nutzt einen Mock-Client (kein echter Versand)
- Unit-Tests (Parser, Signatur, Client), DB-/Integrationstests für den Webhook-Fluss

### 12. Tool-Layer, MCP, CRM, Modell
- `src/tools/`: ein Werkzeugsatz mit strikten Schemas (Chatwoot, CRM, Wissen & Regeln, Einwilligungen, Budget); Engine nutzt ihn direkt
- `/api/mcp` (Streamable HTTP, zustandslos), Auth per Bearer-Token pro Studio (Hash in `mcp_tokens`, widerrufbar, Verwaltung im Admin); RLS-Tests
- `CrmProvider` mit Adaptern `internal` (bestehender `SchedulingProvider`) und `magicline` (Stub/Mock); Auswahl pro Studio
- Modelladapter Anthropic (Claude Haiku, Standard) und OpenAI (Alternative); ohne Freigabe Mock
- Tests: Schemas, MCP-Protokoll (initialize, tools/list, tools/call, Auth), Adapter

### 13. Kampagnen & Budgets
- Tabellen `plans`, `studio_subscriptions`, `message_templates`, `campaigns`, `campaign_recipients`, `marketing_sends`, `budget_alerts`; RLS-Tests
- Tarife Start/Pro und Ketten-Rabatt als Daten; Budget = inkludierter Betrag; Warnung bei 80 %/100 %; danach je Einstellung Marketing stoppen oder nach Verbrauch abrechnen; Kundenantworten nie gestoppt
- Excel-/CSV-Import mit Einwilligungsfeld (ohne Einwilligung: kein Marketing)
- Reaktivierung: nur mit Einwilligung, ohne Abmeldung, max. 1 Nachricht pro Person und Quartal (DB-Constraint), kleine Pakete, nur über freigegebene Vorlage
- Scheduler `/api/cron/tick` (geschützt per `CRON_SECRET`): Erinnerungen, Kampagnenpakete, Outbox-Wiederholung, Budgetwarnungen

### 14. Self-Service-Onboarding
- Registrierung (E-Mail/Passwort), Studio anlegen, Inhaber·in-Rolle, Tarifwahl
- Kanäle verbinden: Chatwoot-Account per Platform-API anlegen (Mock ohne Zugang), Meta Embedded Signup vorbereitet (Konfiguration, deaktiviert bis App-ID vorliegt)
- Wissen ausfüllen (geführte Schritte), Testchat
- Stripe: Checkout-Session, Kundenportal, Webhook (Signaturprüfung) aktualisiert `studio_subscriptions`; ohne Schlüssel deaktiviert mit klarer Meldung

### 15. Dashboard & Präsentation
- Kennzahlen: Gespräche, Anteil von der KI gelöst, Übergaben, Buchungen, Antwortzeit, Kampagnen, Budgetverbrauch
- WhatsApp-Ersparnis: eingesparte Arbeitszeit und Kosten (Annahmen sichtbar und einstellbar)
- Demo-Modus für Präsentationen; öffentliche Landingpage (Tarife aus der DB)

### 16. Pilot-Bereitschaft
- E2E-Szenarien für den gesamten Fluss (Chatwoot-Webhook gegen Mock-Server, Übergabe, Kampagne, Onboarding)
- Doku: README, DEMO.md, ARCHITECTURE.md auf Endstand; `docs/PILOT.md` Checkliste
- HANDOFF.md als geordnete Go-Live-Checkliste
