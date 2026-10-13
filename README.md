# Kraftwerk Fitness – Assistenz-Prototyp

Prototyp einer Kommunikations- und Buchungsanwendung für das (fiktive) Studio **Kraftwerk Fitness** mit der KI-Assistentin **Mia**.

Umfang der ersten Version:

- WhatsApp-Kommunikation mit Interessenten und Mitgliedern (vorerst über einen Simulator)
- Antworten der Assistentin auf Basis der Studio-Informationen
- Terminbuchung im Trainerkalender
- Versand eines Links zur Mitgliedschaftsanmeldung
- genau eine Folge-Erinnerung (nur mit Grundlage, ohne Widerspruch)
- Übergabe an das Team
- Verarbeitung von Abmeldungen

Nicht enthalten: Massenversand, Geburtstagsgrüße, Bewertungsanfragen.

## Stack

Next.js 16 (App Router, TypeScript) · Tailwind CSS 4 · shadcn/ui (Radix) · Lucide · Supabase (PostgreSQL, Auth) · OpenAI-Adapter (serverseitig, standardmäßig aus) · Vitest · Playwright

## Modi

| | Demo (`APP_MODE=demo`) | Connected (`APP_MODE=connected`) |
|---|---|---|
| Daten | fiktive Seed-Daten in lokalem Supabase | Supabase (lokal oder EU-Projekt) |
| Login | Supabase Auth (Demo-Konten) | Supabase Auth |
| WhatsApp | Simulator | Adapter, bis Zugänge vorliegen |
| Assistenz | deterministischer Mock | Mock oder OpenAI (nur nach Freigabe) |
| Mitgliedschaft | lokale Simulation | Adapter für externen Anbieter |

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

Demo-Zugänge (fiktiv, nur lokal; Passwort = `SEED_STAFF_PASSWORD`, Standard `kraftwerk-demo-2026`):

| E-Mail | Rolle |
|---|---|
| `inhaberin@kraftwerk.test` | Inhaber·in (alle Rechte) |
| `team@kraftwerk.test` | Team (keine Einstellungen, kein Export/Löschen) |

Das Seed-Skript läuft nur gegen lokale Supabase-URLs (sonst ausdrücklich `SEED_ALLOW_REMOTE=true`). Es gibt keine Selbstregistrierung; Konten legt die Studio-Verwaltung an.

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
  5. Modell (Mock oder OpenAI) ↔ Werkzeuge mit strikten Schemas (src/assistant/tools.ts)
  6. Antwort nur, wenn ai_epoch unverändert (assistant_append_message)
Team-Oberfläche → Nutzer-Client (RLS) + staff_*-Funktionen (prüfen Mitgliedschaft)
```

- `src/domain/` – reine Fachlogik (Absichtserkennung, Datumsangaben, freie Slots)
- `src/assistant/` – Modellprotokoll, Werkzeug-Schemas, Runner mit Limits, Mock-Modell, Ausgabefilter
- `src/server/` – Konfiguration, Auth-Kontext, Engine, Server Actions, Abfragen
- `supabase/migrations/` – Schema, RLS, Funktionen

## Datenschutz & Sicherheit

Siehe [docs/PRIVACY.md](docs/PRIVACY.md) (Rollen, Datenflüsse, Rechtsgrundlagen zur Bestätigung, AVV/DPA, Fristen, Vorfälle) und [docs/SECURITY.md](docs/SECURITY.md) (Bedrohungsmodell, RLS, Assistenz-Grenzen, offene Punkte).

## Projektorganisation

Aufgaben, Status und PRs: [TASKS.md](TASKS.md). Branch-Modell: `main` bleibt auf dem Initial Commit, jede Aufgabe in eigenem Branch → PR nach `dev`.
