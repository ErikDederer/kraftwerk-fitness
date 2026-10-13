# Aufgaben

Prozess: Jede Aufgabe = eigener Branch von aktuellem `dev`, PR nach `dev`, CI grün, Merge. `main` bleibt auf dem Initial Commit.

Status: ⏳ offen · 🚧 in Arbeit · ✅ in `dev` gemergt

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
- Relevante Integrationstests (Supabase lokal) grün oder ausdrücklich als nicht ausgeführt vermerkt
- Keine Secrets, keine echten personenbezogenen Daten im Repo
- Autorisierung und RLS für jede neue Datenoperation
- TASKS.md aktualisiert

## Akzeptanzkriterien je Aufgabe

### 1. Fundament
- `pnpm dev` startet; App-Shell mit Navigation (Übersicht, Nachrichten, Kalender, Mitgliedschaften, Wissen & Regeln)
- Env-Validierung: fehlende Konfiguration in Production → sichere Fehlerseite, kein stiller Demo-Fallback
- Demo-Banner „Demo · Keine echten Nachrichten, Verträge oder Zahlungen“ in Demo-Modus
- CI: lint, typecheck, unit, build

### 2. Supabase & Auth
- Migrationen für alle Kernentitäten, RLS auf allen Tabellen, Rollen owner/admin/staff
- Login für Mitarbeitende; geschützte Routen
- Tests mit echten Nutzerrollen: anonym sieht nichts, fremdes Studio sieht nichts, keine Selbst-Hochstufung, keine `studio_id`-Änderung

### 3. Inbox
- Liste mit Suche/Filter, Verlauf, Kundenkarte; Status KI aktiv / Team erforderlich / Vom Team übernommen / Abgeschlossen
- Simulator mit Schnellantworten; Übernahme, Rückgabe an KI, Abschluss
- Laufende KI-Antwort wird nach Übernahme nicht gesendet (Test)
- Abmeldung: einmalige Bestätigung, Ereignis gespeichert, neue Anfragen werden weiter beantwortet

### 4. Buchung
- Wochenkalender mit Trainerfilter, freie Zeiten, Termine; Darstellung Europe/Berlin
- Buchung nur serverseitig, erneute Verfügbarkeitsprüfung, Überschneidungsschutz in PostgreSQL
- Gleicher Idempotency-Key → keine zweite Buchung; parallele Buchungen → keine Überschneidung (Tests)

### 5. Mitgliedschaft & Erinnerung
- Status: nicht gesendet / gesendet / abgeschlossen / unbekannt
- Demo-Abschlussseite ohne echte Zahlung; Abschluss → Mitglied, Erinnerung storniert
- Höchstens eine Erinnerung, nur mit Einwilligung, ohne Abmeldung, passender Gesprächsstatus; „24 Stunden simulieren“ nur in Demo und idempotent
- Unbekannter Status → keine automatische Erinnerung, Prüfung durch Team

### 6. Assistenz
- Bearbeitbares Wissen und Schalter; Antworten nutzen aktuellen Stand
- Übersicht mit Kennzahlen aus App-Daten und getrennt ausgewiesenen (geschätzten) Kosten
- Strikte Tool-Schemas, serverseitiger Kontext, Limits (Tool-Aufrufe, Kontext, Zeit, Budget)
- OpenAI-Adapter nur serverseitig, deaktiviert bis Modell bestätigt (`gpt-4o-mini` vs. `gpt-4.1-mini`)

### 7. Datenschutz
- Export und Anonymisierung pro Kontakt (berechtigte Rolle), konfigurierbare Aufbewahrung
- docs/PRIVACY.md, docs/SECURITY.md

### 8. Demo-Bereitschaft
- Playwright-Szenarien A–E grün, DEMO.md (5–7 Minuten)
