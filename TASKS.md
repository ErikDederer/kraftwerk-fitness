# Aufgaben – Tresen AI

Prozess: Jede Aufgabe = eigener Branch vom aktuellen `dev`, PR nach `dev`, CI grün, Squash-Merge.
`main` bleibt unverändert. Diese Datei ist die einzige Wahrheit über den Fortschritt.
Was menschliches Handeln braucht, steht in [HANDOFF.md](HANDOFF.md); die Zielarchitektur in
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

Status: ⏳ offen · 🚧 in Arbeit · ✅ in `dev` gemergt · ⛔ blockiert (siehe HANDOFF.md)

**Stand:** Produktplan 9–16, Review-Runden 17–30 und „Branchen & Performance“ (31–39) vollständig in `dev`; Phase B (Konnektoren, ab 40) in Arbeit, Phase C–D geplant. Menschliche Schritte: HANDOFF.md → „Go-Live-Reihenfolge“.

## Branchen & Performance

Ziel: Tresen AI wird von „nur Fitnessstudios“ zur branchenübergreifenden KI-Rezeption für Dienstleister.
Branchenunterschiede sind Daten (`branch_packages`), der Code kennt nur drei Buchungsmodelle (Slot, Stay, Lead).
Medizin/Physiotherapie bewusst nicht (Gesundheitsdaten).

| # | Branch | Inhalt | Status | PR |
|---|---|---|---|---|
| 31 | `feat/business-branches` | `studios` → `businesses` (Migration, Daten bleiben), `branch_packages` + Seed (30 Branchen), Wörterbuch in UI/Assistentin, Registrierung mit Branchenwahl, Demo-Betriebe je Modell | ✅ | [#34](https://github.com/ErikDederer/kraftwerk-fitness/pull/34) |
| 32 | `perf/pagination-virtualization` | Keyset-Pagination, Virtualisierung, Indizes, serverseitige Suche (pg_trgm), Large-Seed, Lasttests | ✅ | [#35](https://github.com/ErikDederer/kraftwerk-fitness/pull/35) |
| 33 | `feat/slot-model` | Ressourcen-Typen, Kapazität; Pakete Beauty, Tattoo, Restaurant, Werkstatt funktionsfähig | ✅ | [#36](https://github.com/ErikDederer/kraftwerk-fitness/pull/36) |
| 34 | `feat/lead-and-external-link` | Lead-Modus (Anfragen statt Kalender), externer Buchungslink | ✅ | [#37](https://github.com/ErikDederer/kraftwerk-fitness/pull/37) |
| 35 | `feat/stay-model` | Stay für Hotel/Ferienwohnung/Autovermietung/Verleih, Belegungsplan | ✅ | [#38](https://github.com/ErikDederer/kraftwerk-fitness/pull/38) |
| 36 | `perf/model-context-summary` | Kontextbegrenzung + fortlaufende Zusammenfassung | ✅ | [#39](https://github.com/ErikDederer/kraftwerk-fitness/pull/39) |
| 37 | `feat/branch-landing-pages` | Neutrale Startseite, 14 Branchen-Unterseiten | ✅ | [#40](https://github.com/ErikDederer/kraftwerk-fitness/pull/40) |
| 38 | `fix/small-review` | Tageszeiten, „Widerspruch erfassen“ nur mit Einwilligung, Kostenvergleich | ✅ | [#41](https://github.com/ErikDederer/kraftwerk-fitness/pull/41) |
| 39 | `docs/branches` | ARCHITECTURE.md, README, DEMO.md (Demo je Modell), HANDOFF.md | ✅ | [#42](https://github.com/ErikDederer/kraftwerk-fitness/pull/42) |

## Phase B – Konnektor-Bereitschaft („nur noch Schlüssel eintragen“)

Definition of Ready je Anbindung: (1) Adapter-Interface + echte Implementierung nach offizieller Doku, Mock für Demo/Tests ·
(2) Vertragstests gegen Beispielantworten aus der Doku (Fixtures) inkl. Fehler, Retry, Rate-Limit · (3) Env-Validierung, fehlende
Werte als verständliche Meldung in der UI – nie stiller Fallback · (4) Einrichtung per Klick/OAuth, Secrets verschlüsselt
(`APP_ENCRYPTION_KEY`) · (5) Health-Status je Verbindung in Einstellungen · (6) HANDOFF.md-Eintrag (welche Zugangsdaten, woher, welche Variable).

| # | Branch | Inhalt | Status | PR |
|---|---|---|---|---|
| 40 | `feat/connector-framework` | Tabelle `connections` (Anbieter, Status, verschlüsselte Zugangsdaten, letzte Synchronisierung, letzter Fehler), gemeinsamer HTTP-Client (Timeout, Retry mit Backoff, Rate-Limit), Fixture-Harness für Vertragstests, Seite Einstellungen → Verbindungen | ✅ | [#43](https://github.com/ErikDederer/kraftwerk-fitness/pull/43) |
| 41 | `feat/meta-connectors` | WhatsApp-Vorlagen-Sync (Status aus Meta), Lead-Ads-Webhook (Signatur, Verify-Token) → Kontakt + erste Vorlage mit Einwilligungsprüfung, Click-to-WhatsApp-Herkunft erkennen, Status Instagram/Messenger | ✅ | [#55](https://github.com/ErikDederer/kraftwerk-fitness/pull/55) |
| 42 | `feat/model-providers` | Modellwahl je Betrieb (Anthropic Haiku, OpenAI, Mock), Kosten je Aufruf aus Ein-/Ausgabe-Tokens, Prompt-Caching, Vertragstests beider Adapter | ✅ | [#44](https://github.com/ErikDederer/kraftwerk-fitness/pull/44) |
| 43 | `feat/stripe-billing` | Checkout, Kundenportal, Webhooks (Bestand geprüft), Ketten-Coupon, Verbrauchsabrechnung über Budget als Rechnungsposition; Vertragstests | ✅ | [#45](https://github.com/ErikDederer/kraftwerk-fitness/pull/45) |
| 63 | `feat/booking-deposits` | Anzahlungs-/Zahlungslinks für Buchungen über Stripe Connect (Betrieb als Händler, Direktzahlungen, Accounts v2) – aus 43 herausgelöst, braucht die Entscheidung „Connect-Plattform ja/nein“ (HANDOFF H7) | ✅ | [#55](https://github.com/ErikDederer/kraftwerk-fitness/pull/55) |
| 44 | `feat/calendar-sync` | Google Calendar und Microsoft 365 per OAuth (Zwei-Wege-Sync der Belegung), iCal-Export je Betrieb/Ressource | ✅ | [#47](https://github.com/ErikDederer/kraftwerk-fitness/pull/47) |
| 45 | `feat/branch-software` | Clients nach öffentlicher Doku bzw. dokumentierte Stubs: Magicline (Fitness), Shore (Beauty), Beds24/Apaleo (Hotel), resmio/Quandoo (Restaurant) hinter `CrmProvider`/`SchedulingProvider` | ✅ | [#55](https://github.com/ErikDederer/kraftwerk-fitness/pull/55) |
| 46 | `feat/email-smtp` | SMTP-Adapter; Budgetwarnungen (T3), neue Anfrage ans Team, Grundlage für den Wochenbericht (Einladungen laufen weiter über Supabase Auth) | ✅ | [#46](https://github.com/ErikDederer/kraftwerk-fitness/pull/46) |
| 47 | `docs/telephony-interface` | Nur Interface + Architektur-Notiz (Twilio ConversationRelay mit denselben Tools über MCP) – keine Implementierung | ✅ | [#47](https://github.com/ErikDederer/kraftwerk-fitness/pull/47) |

## Phase C – Konkurrenzfähigkeit & Erlebnis

| # | Branch | Inhalt | Status | PR |
|---|---|---|---|---|
| 48 | `docs/competition` | `docs/COMPETITION.md`: Funktionsmatrix und Lücken aus öffentlich zugänglichen Quellen (Studio Partner, StudioPilot, FrontdeskAI, Shore, Treatwell-Messaging); kaufentscheidende Lücken als Aufgaben | ✅ | [#50](https://github.com/ErikDederer/kraftwerk-fitness/pull/50) |
| 49 | `feat/reminders-reschedule` | Terminerinnerung vor dem Termin (Utility-Vorlage, möglichst im offenen Service-Fenster), Umbuchung und Absage im Chat | ✅ | [#48](https://github.com/ErikDederer/kraftwerk-fitness/pull/48) |
| 50 | `feat/waitlist` | Warteliste bei ausgebuchten Zeiten, Benachrichtigung bei frei werdendem Platz (nur mit Zustimmung im Chat) | ✅ | [#48](https://github.com/ErikDederer/kraftwerk-fitness/pull/48) |
| 51 | `feat/multilingual` | Antwort in der Sprache der Kundin (mind. DE, EN, TR, RU, PL, AR, UK), Wissen bleibt Deutsch; feste Servertexte übersetzt | ✅ | [#49](https://github.com/ErikDederer/kraftwerk-fitness/pull/49) |
| 52 | `feat/opening-hours` | Strukturierte Öffnungszeiten und Feiertage; Übergaben außerhalb der Zeiten mit ehrlicher Erwartung („Wir melden uns morgen ab 9 Uhr“) | ✅ | [#49](https://github.com/ErikDederer/kraftwerk-fitness/pull/49) |
| 53 | `feat/review-requests` | Bewertungsanfrage nach dem Termin – optional, standardmäßig aus, nur mit Einwilligung | ✅ | [#50](https://github.com/ErikDederer/kraftwerk-fitness/pull/50) |
| 54 | `feat/weekly-report` | Wochenbericht per E-Mail: Anfragen, Buchungen, Ersparnis, offene Übergaben | ✅ | [#50](https://github.com/ErikDederer/kraftwerk-fitness/pull/50) |
| 55 | `feat/onboarding-polish` | Onboarding ≤ 4 Schritte mit Fortschritt, Beispielantworten je Branche, sofort Testchat; Skeletons, leere Zustände, Fehlermeldungen in einem Satz mit Lösung | ✅ | [#53](https://github.com/ErikDederer/kraftwerk-fitness/pull/53) |
| 56 | `feat/a11y-mobile` | axe für alle Seiten in allen Demo-Betrieben ohne kritische Befunde, 375 px vollständig bedienbar, Inbox-Antworten am Handy | ✅ | [#53](https://github.com/ErikDederer/kraftwerk-fitness/pull/53) |
| 57 | `feat/demo-mode` | Demo-Betriebe Fitness, Friseur, Restaurant, Hotel, Handwerk vollständig; Präsentationsmodus überall; „Demo zurücksetzen“ je Betrieb | ✅ | [#53](https://github.com/ErikDederer/kraftwerk-fitness/pull/53) |

Stand Phase B/C: 45 – Verzeichnis von 21 bekannten Systemen mit Vertrag für Anbindungen; Clients bewusst erst mit Doku und Testkonto (`docs/INTEGRATIONS.md`). 41 – Lead schreibt zuerst selbst, sonst ein Erstkontakt mit freigegebener Vorlage.
55 – Onboarding in vier Schritten bis zur Buchung im Testchat ist per E2E belegt; Lade-, Leer- und Fehlerzustände stammen aus früheren Aufgaben, neu ist die Seite für unbekannte Adressen.
57 – Präsentationsmodus gilt jetzt für die ganze App (Namen, Telefonnummern und E-Mail-Adressen ausgeblendet, auch in Nachrichtentexten); Demo-Betriebe und „Demo zurücksetzen“ stammen aus früheren Aufgaben. 63 – entschieden: Stripe Connect mit dem Betrieb als Händler.

## Phase D – Betriebsreife

| # | Branch | Inhalt | Status | PR |
|---|---|---|---|---|
| 58 | `feat/observability` | Strukturierte Logs ohne personenbezogene Inhalte, Fehler-Tracking-Adapter (Sentry, per Env optional), `/api/health` inkl. Abhängigkeiten | ✅ | [#51](https://github.com/ErikDederer/kraftwerk-fitness/pull/51) |
| 59 | `feat/security-hardening` | Rate-Limits in geteiltem Speicher (Redis), CSP, Webhook-Signaturen überall, MFA für Inhaber·innen, Audit-Log für Rollen- und Datenschutzaktionen; docs/SECURITY.md | ✅ | [#51](https://github.com/ErikDederer/kraftwerk-fitness/pull/51) |
| 60 | `chore/backup-restore` | Backup und Wiederherstellung dokumentiert und per Skript getestet | ✅ | [#51](https://github.com/ErikDederer/kraftwerk-fitness/pull/51) |
| 61 | `chore/staging-profile` | Staging-Profil (`APP_MODE=connected` gegen Testkonten) mit Checkliste | ✅ | [#51](https://github.com/ErikDederer/kraftwerk-fitness/pull/51) |
| 62 | `docs/final` | README, ARCHITECTURE, DEMO, PRIVACY, SECURITY, COMPETITION auf Endstand; HANDOFF.md als Go-Live-Checkliste (nur Zugangsdaten, Verträge, Entscheidungen – mit Reihenfolge und Aufwand); Selbstprüfung 1–10 mit Screenshots | ✅ | [#53](https://github.com/ErikDederer/kraftwerk-fitness/pull/53) |
| 64 | `chore/public-demo` | Öffentliche Demo: Zugang mit einem Klick, stündlicher Reset, gesperrte Aktionen, keine Indexierung, `render.yaml` | ✅ | [#53](https://github.com/ErikDederer/kraftwerk-fitness/pull/53) |
| 65 | `fix/privacy-waitlist` | Warteliste in der Datenauskunft je Kontakt; Anonymisieren beendet offene Einträge | ✅ | [#54](https://github.com/ErikDederer/kraftwerk-fitness/pull/54) |
| 66 | `feat/proactive-languages` | Erinnerung, Warteliste, Anzahlung, Einwilligungsfragen und Bewertungsbitte in der Sprache der Kundin | ✅ | [#56](https://github.com/ErikDederer/kraftwerk-fitness/pull/56) |

## Review-Runde 2: Echte Daten schützen & verständlicher

| # | Branch | Inhalt | Status | PR |
|---|---|---|---|---|
| 23 | `fix/test-bookings` | Testbuchungen aus dem Testchat markieren, blockieren keine echten Termine, nach 24 h entfernt | ✅ | [#26](https://github.com/ErikDederer/kraftwerk-fitness/pull/26) |
| 24 | `fix/campaign-messages` | Kampagnen-Nachrichten im Gespräch als „Kampagne“, Status „Wartet auf Antwort“ bis zur Antwort | ✅ | [#27](https://github.com/ErikDederer/kraftwerk-fitness/pull/27) |
| 25 | `feat/channel-status` | Website-Chat „Code noch nicht eingebaut“ bis zur ersten Nachricht, verbundenes Konto + „Trennen“, Demo-Kanäle im Seed | ✅ | [#28](https://github.com/ErikDederer/kraftwerk-fitness/pull/28) |
| 26 | `feat/consent-capture` | „Einwilligung erfassen“ mit Herkunft und Zeitstempel als Nachweis (RLS, Tests) | ✅ | [#29](https://github.com/ErikDederer/kraftwerk-fitness/pull/29) |
| 27 | `feat/team-invites` | Teammitglied per E-Mail einladen (Team/Admin), annehmen, entfernen (RLS, Tests) | ✅ | [#30](https://github.com/ErikDederer/kraftwerk-fitness/pull/30) |
| 28 | `fix/clarity` | Leere Vorschau „Kunden zurückholen“ erklärt, Ersparnis als Monatshochrechnung, einheitliche Begriffe | ✅ | [#31](https://github.com/ErikDederer/kraftwerk-fitness/pull/31) |
| 29 | `feat/knowledge-autosave` | Assistentin: automatisches Speichern statt einzelner Buttons | ✅ | [#32](https://github.com/ErikDederer/kraftwerk-fitness/pull/32) |
| 30 | `fix/calendar-mobile` | Wochenraster lesbar (Name + Uhrzeit, Details bei Klick), mobil ab „Heute“, Feinschliff mobil | ✅ | [#33](https://github.com/ErikDederer/kraftwerk-fitness/pull/33) |

## Review-Runde: Fehler & einfache Bedienung

Leitprinzip: so einfach wie möglich, eine klare Aktion pro Bildschirm, Details erst auf Klick. Zielgruppe: Studio-Inhaber·in ohne Technikkenntnisse, die alles selbst einrichtet.

| # | Branch | Inhalt | Status | PR |
|---|--------|--------|--------|----|
| 17 | `fix/review-bugs` | Demo-Modell (Terminauswahl, Zustimmung, mehrere Themen), Gesprächskopf, konsistente Kennzahlen, Texte | ✅ | [#20](https://github.com/ErikDederer/kraftwerk-fitness/pull/20) |
| 18 | `feat/whatsapp-savings` | Echte WhatsApp-Ersparnis (Service- vs. Marketing-Gespräche, Meta-Preise konfigurierbar) | ✅ | [#21](https://github.com/ErikDederer/kraftwerk-fitness/pull/21) |
| 19 | `feat/simplified-navigation` | „du“ überall, neue Navigation (7 Punkte) mit Weiterleitungen, Start, Kontakte, Kunden zurückholen, Assistentin, Einstellungen | ✅ | [#22](https://github.com/ErikDederer/kraftwerk-fitness/pull/22) |
| 20 | `feat/channels-wizard` | Kanal-Karten mit einem „Verbinden“-Button, automatische Einrichtung, Website-Chat-Code | ✅ | [#23](https://github.com/ErikDederer/kraftwerk-fitness/pull/23) |
| 21 | `feat/ui-calm` | Weniger Rauschen (Texte, Farben, Badges), Demo-Menü, leere Zustände, Onboarding in 4 Schritten, mobil 375 px | ✅ | [#24](https://github.com/ErikDederer/kraftwerk-fitness/pull/24) |
| 22 | `docs/readme-refresh` | README auf Ist-Stand (Selbstregistrierung, Architektur, „Simuliert vs. angebunden“) | ✅ | [#25](https://github.com/ErikDederer/kraftwerk-fitness/pull/25) |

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

### 31. Branchen & Umbenennung
- Migration benennt `studios` → `businesses`, `studio_id` → `business_id` (alle Tabellen), Constraints/Indizes/Richtlinien/Trigger und Funktionsrümpfe um; Daten, Fremdschlüssel und RLS bleiben erhalten, Ausführungsrechte von RPCs exakt wiederhergestellt (Test)
- `branch_packages` (Code, Name, Icon, Gruppe, Buchungsmodell, Wörterbuch, Fragebogen, Leistungen, Startressourcen, Vorlagen, Kennzahlen, Lead-Felder, Testchat-Beispiele, Landingpage-Inhalt); öffentlich nur lesbar (RLS-Test); Seed aller Branchen aus `scripts/branch-packages/catalog.ts` (`pnpm branches:sql`)
- `businesses.branch_code` (FK, nur Service-Rolle änderbar); Wissensthemen und Leistungscodes frei je Paket
- UI-Begriffe aus dem Wörterbuch (Navigation, Start, Kontakte, Termine, Assistentin, Zurückholen, Kontaktkarte, Testchat); Systemprompt, Werkzeuge und Demo-Modell aus dem Paket
- Registrierung: „Was für ein Betrieb bist du?“ (Kacheln nach Gruppen, Suche), `?branche=hotel` übernimmt die Branche bis in die Einrichtung; Anlage nutzt Fragebogen, Leistungen, Ressourcen und Vorlage des Pakets
- Demo-Betriebe Friseur, Restaurant, Hotel, Handwerk zusätzlich zum Fitness-Demo, Wechsel in der Sidebar

### 32. Pagination & Virtualisierung
- Verlauf: zuerst die letzten 50 Nachrichten (`messages_page`, Keyset über `created_at, id`), ältere beim Hochscrollen mit gehaltener Scrollposition, neue live (Supabase Realtime serverseitig → Server-Sent Events `/api/live`, Polling-Fallback)
- Gesprächs- und Kontaktliste: Cursor-Pagination + Virtualisierung (TanStack Virtual); Suche serverseitig mit Debounce (Trigramm-Index über Name + Telefon)
- Indizes für alle Listen nach `business_id` + Zeit/Status; RLS als Mengenprüfung (`business_id IN (SELECT private.member_business_ids())`) statt Funktionsaufruf je Zeile
- Kennzahlen, Kontaktzähler, Kampagnen- und Nutzungsstatistik als Aggregations-RPCs; Vorschau/erste Rolle je Gespräch vorberechnet (Trigger)
- `pnpm db:seed --large` (1 Gespräch mit 3.000 Nachrichten, 10.000 Kontakte, 500 Gespräche), `pnpm perf:explain`; Playwright-Lasttest in CI: Seiten < 2 s, keine Abfrage > 200 ms

### 40. Konnektor-Rahmen
- `connections` je Betrieb und Anbieter: Status (`not_connected`, `connected`, `error`), Zugangsdaten nur verschlüsselt, `last_sync_at`, `last_error` (ohne personenbezogene Inhalte); RLS: Inhaber·in/Admin lesen den Status, nie die Geheimnisse; Schreiben nur Server
- HTTP-Client: Timeout, begrenzte Wiederholungen mit Backoff bei 429/5xx (beachtet `Retry-After`), keine Wiederholung bei 4xx; einheitliche Fehlerklassen
- Vertragstest-Harness: Fixtures aus der offiziellen Doku je Anbieter, je Adapter Erfolg, Fehler, Rate-Limit, Timeout
- Einstellungen → Verbindungen: eine Karte je Anbindung mit „Verbunden / Fehler / letzte Synchronisierung“ und genau einem Knopf; fehlende Server-Konfiguration als ein verständlicher Satz

### 41. Meta
- Vorlagen-Sync: Status (genehmigt, abgelehnt, in Prüfung) aus der WhatsApp Business Management API ersetzt die manuelle Markierung (T2); abgelehnte Vorlagen sperren Kampagnen
- Lead Ads: Webhook mit Verify-Token und `X-Hub-Signature-256`; Lead → Kontakt (Quelle „Lead-Formular“), Einwilligung nur, wenn das Formular sie ausdrücklich enthält; erste Vorlage nur mit Einwilligung und Quartalsgrenze
- Click-to-WhatsApp: Herkunft (Anzeige/Kampagne) aus dem Referral am Gespräch gespeichert und in Kennzahlen sichtbar
- Vertragstests mit Beispiel-Payloads aus der Meta-Doku; HANDOFF-Eintrag

### 42. Modelle
- Modell je Betrieb wählbar (nur freigegebene Anbieter); Kosten je Aufruf aus Ein- und Ausgabe-Tokens mit konfigurierbaren Preisen statt Pauschale
- Anthropic: Prompt-Caching für Systemregeln und Werkzeuge; Cache-Treffer in der Nutzung sichtbar
- Vertragstests: Werkzeugaufruf, Text, Ablehnung, Rate-Limit, Timeout – je Adapter

### 43. Stripe
- Checkout, Portal und Webhooks gegen Fixtures der Stripe-Doku; Ketten-Coupon automatisch ab dem zweiten Betrieb
- Verbrauch über Budget (Regel „nach Verbrauch“) wird monatlich als Rechnungsposition angelegt – idempotent je Monat
- Anzahlungs-/Zahlungslinks für Buchungen sind als Aufgabe 63 herausgelöst: Das Geld gehört dem Betrieb → Stripe Connect (Betrieb als Händler mit Direktzahlungen), nicht das Abo-Konto von Tresen

### 44. Kalender
- OAuth für Google und Microsoft 365 (Tokens verschlüsselt, Widerruf = „Trennen“); belegte Zeiten aus dem Kalender blockieren Vorschläge, Buchungen aus Tresen erscheinen im Kalender
- iCal-Export (geheime URL, widerrufbar) je Betrieb und je Ressource
- Vertragstests mit Beispielantworten; Konflikte und abgelaufene Tokens führen zu Status „Fehler“ mit Lösung

### 45. Branchensoftware
- Je Anbieter ein Client hinter den bestehenden Interfaces; wo die Doku nicht öffentlich ist: Stub mit dokumentierter Lücke und klarer Meldung
- Auswahl je Betrieb in Einstellungen → Verbindungen; Vertragstests je Client

### 46. E-Mail
- SMTP-Adapter mit Env-Validierung; ohne Konfiguration zeigt die App den Link/Hinweis statt still nichts zu senden
- Einladungen, Budgetwarnung 80/100 %, „Neue Anfrage“ ans Team; Vorlagen als Klartext + HTML, ohne personenbezogene Inhalte im Betreff

### 47. Telefonie
- `TelephonyProvider`-Interface und Architektur-Notiz; keine Implementierung, kein Code-Pfad zur Laufzeit

### 48. Wettbewerb
- Nur öffentlich zugängliche Quellen (Websites, Preise, Doku), keine Logins; Funktionsmatrix, Preisvergleich, Lückenliste mit Priorität

### 49. Erinnerung, Umbuchung, Absage
- Erinnerung je Branche schaltbar (Standard an), als Utility-Vorlage bzw. freie Nachricht im offenen Service-Fenster; genau eine je Buchung
- Im Chat: „verschieben“ → neue Vorschläge, alte Buchung erst nach bestätigter neuer storniert; „absagen“ → Rückfrage, dann Storno; alles serverseitig auf die eigene Buchung begrenzt

### 50. Warteliste
- Bei „nichts frei“: Angebot der Warteliste; Eintrag mit Zeitraum; wird etwas frei, eine Nachricht an die erste Person (Service-Fenster oder Utility-Vorlage), Platz kurz reserviert

### 51. Mehrsprachigkeit
- Sprache der Kundin wird erkannt und am Gespräch gespeichert; Antworten und feste Servertexte (KI-Hinweis, Abmeldung, Übergabe) in dieser Sprache; Abmeldung wird in allen unterstützten Sprachen deterministisch erkannt

### 52. Öffnungszeiten & Feiertage
- Strukturierte Zeiten je Wochentag und Ausnahmen (Feiertage je Bundesland, Betriebsferien); Übergabetext nennt den nächsten Öffnungszeitpunkt

### 53. Bewertungsanfrage
- Standard aus; nur mit Einwilligung, nie nach Abmeldung, höchstens eine je Buchung; Link aus den Einstellungen

### 54. Wochenbericht
- Montags per E-Mail an Inhaber·in: Anfragen, Buchungen, Ersparnis, offene Übergaben – ohne Namen von Kund·innen

### 55.–57. Erlebnis
- Neue Registrierung als Friseur: Branchenwahl → Fragebogen → Testchat bucht einen Termin – in höchstens 4 Schritten (E2E)
- Jede Seite hat Ladezustand, leeren Zustand mit genau einem nächsten Schritt und Fehlermeldungen in einem Satz mit Lösung
- axe ohne kritische Befunde für alle Seiten in allen fünf Demo-Betrieben; 375 px ohne horizontales Scrollen; Antworten in der Inbox am Handy

### 58.–62. Betrieb
- Logs strukturiert und ohne Namen, Telefonnummern oder Nachrichtentexte (Test); `/api/health` meldet Datenbank, Chatwoot, Redis einzeln
- Rate-Limits überleben Neustarts und gelten über mehrere Instanzen; MFA für Inhaber·innen; Audit-Log deckt Rollen- und Datenschutzaktionen ab
- Wiederherstellung aus dem Backup per Skript in eine leere Instanz geprüft; Staging-Checkliste durchlaufbar

### 33. Slot-Modell
- `trainers` → `resources` (Art: Mitarbeitende, Tisch, Raum, Hebebühne, Fahrzeug, Boot, Einheit; Kapazität; geteilt ja/nein), `trainer_availability` → `availability`, `appointments` → `bookings` (Personenzahl); Umbenennung erhält Daten, Fremdschlüssel, RLS und Ausführungsrechte
- `book_slot`: exklusiv (Termin, Tisch – Personenzahl ≤ Plätze, Exclusion Constraint) und geteilt (Kurs – Summe der Personen ≤ Plätze, unter Sperre, auch parallel korrekt); Idempotenz und Testbuchungen wie bisher
- Leistungen mit `max_party` und fester Reihenfolge (`sort`); ohne genannte Leistung gilt die erste des Betriebs
- Assistentin: Personenzahl aus der Nachricht („Tisch für 4“, „zu zweit“), nur passende Ressourcen, kleinste zuerst; Begriffe aus dem Paket
- Seite „Ressourcen“ (Titel aus dem Wörterbuch: Tische, Stylist·innen, Hebebühnen …) mit Zeiten und Plätzen; Kalender zeigt Buchungen je Ressource
- Tests: jedes Slot-Paket wird nach der Selbstregistrierung im Chat bis zur bestätigten Buchung geprüft (`tests/db/slot-packages.test.ts`); E2E „Tisch für 4 Personen“

### 34. Lead-Modus & externer Buchungslink
- Tabelle `inquiries` (Angaben laut `lead_fields` des Pakets, Status Neu/In Arbeit/Erledigt, Testkennzeichen); Lesen nur das eigene Team, Schreiben nur über RPCs (`create_inquiry` Service-Rolle, `staff_set_inquiry_status` Team); idempotent, höchstens 3 Anfragen je Gespräch und Tag; RLS-Tests
- Assistentin (Betriebe ohne Kalender): beantwortet Wissensfragen, nimmt alles andere als Anfrage auf – fragt nur, was fehlt (Name und Telefonnummer aus dem Kanal ergänzt der Server, das Modell sieht sie nicht)
- „Anfragen“ statt Kalender (Offen/Erledigt, eine Hauptaktion je Anfrage, Keyset-Pagination), Hinweis unter „Braucht deine Aufmerksamkeit“, Kennzahl „Neue Anfragen“
- Externer Buchungslink (`businesses.external_booking_url`, nur https, nur Inhaber·in/Admin): Assistentin verschickt den Link als eigene Nachricht und bucht nicht selbst; Kalender und Ressourcen entfallen
- Datenschutz: Export enthält Anfragen, Anonymisieren entfernt die Angaben, Aufbewahrungsfrist leert erledigte Anfragen, Testanfragen nach 24 h entfernt
- „Dienstag um 19 Uhr“ am Dienstagabend meint den nächsten Dienstag

### 35. Stay-Modell
- Aufenthalte und Mieten liegen in `bookings` (`kind = stay`); `book_stay` bucht über Kalendertage: Übernachtung Anreise 15 Uhr/Abreise 11 Uhr (am Abreisetag neu belegbar), Tagesmiete für Fahrzeuge und Boote 8–20 Uhr (auch ein einzelner Tag). Überschneidungsschutz über denselben Exclusion Constraint, parallel korrekt, idempotent, Testbuchungen blockieren nichts Echtes
- Grenzen: nicht in der Vergangenheit, höchstens 30 Nächte, höchstens ein Jahr im Voraus, Personen ≤ Plätze der Einheit
- Assistentin: Werkzeug `find_stay` (Zeitraum, Personen, gewünschte Art wie „Doppelzimmer“), danach Auswahl und Bestätigung wie bei Terminen; versteht „vom 12. bis 14.“, „3. bis 10. August“, „Freitag bis Sonntag“, „2 Nächte ab Freitag“
- Belegungsplan statt Wochenraster (14 Tage, Zeilen = Einheiten, mobil als Liste); Testbuchungen gekennzeichnet; Einheiten ohne Wochenzeiten
- Tests: jedes Stay-Paket wird nach der Selbstregistrierung im Chat bis zur bestätigten Buchung geprüft (`tests/db/stay.test.ts`); E2E Demo-Hotel
- Offen (Phase C): mehrere Einheiten in einer Buchung („zwei E-Bikes“), Preise je Nacht, eigene An-/Abreisezeiten

### 36. Modellkontext & Zusammenfassung
- Das Modell erhält die letzten N Nachrichten (`ASSISTANT_MAX_HISTORY_MESSAGES`, Standard 12) und die gespeicherte Zusammenfassung des Früheren (`conversations.summary`) – unabhängig von der Länge des Gesprächs
- Die Zusammenfassung wird nach der Antwort fortgeschrieben, sobald sich mindestens 6 ältere Nachrichten angesammelt haben; bereits Zusammengefasstes wird nicht erneut gelesen. Mit freigegebenem Modell fasst das Modell zusammen (als Nutzung erfasst), sonst ein Auszug ohne Modell
- Nachrichten mit möglicher Gesundheitsangabe erreichen das Modell auch später nicht (Platzhalter im Fenster, nicht in der Zusammenfassung)
- Löschen eines Kontakts und die Aufbewahrungsfrist entfernen die Zusammenfassung
- `pnpm perf:explain` prüft Kontextfenster, Zusammenfassung, Anfragen und Belegungsplan gegen den Large-Seed

### 37. Branchen-Landingpages
- `/` ist branchenneutral (Kacheln aller 14 Unterseiten, Funktionen, Ablauf, Preise, FAQ); Tarifbeschreibungen ohne Fitness-Begriffe
- Unterseiten `/fitness`, `/beauty`, `/tattoo`, `/massage`, `/werkstatt`, `/fahrschule`, `/hotel`, `/ferienwohnung`, `/autovermietung`, `/verleih`, `/restaurant`, `/escape-room`, `/handwerk`, `/reinigung` – öffentlich, Inhalte aus `branch_packages.landing`: Schmerzpunkte, Lösung, Beispiel-Chat (animiert, ohne JavaScript, respektiert „Bewegung reduzieren“), Rechenbeispiel Ersparnis, Preise, FAQ mit den Begriffen der Branche, CTA `/registrieren?branche=…`
- SEO: Titel, Beschreibung, kanonische Adresse, Open-Graph-Bild je Branche, FAQ als strukturierte Daten, `sitemap.xml`, `robots.txt`
- Die Liste der Unterseiten (`LANDING_SLUGS`) steuert Routing, Proxy-Freigabe und Sitemap; ein DB-Test hält sie mit den Paketen synchron. Unbekannte Pfade bleiben geschützt
- Lighthouse mobil (Production-Build): Performance 98, Barrierefreiheit 100, Best Practices 100, SEO 100 (`/`, `/hotel`, `/handwerk`); axe ohne schwere Befunde; 375 px ohne horizontales Scrollen

### 38. Kleine Review-Punkte
- Tageszeiten (Beginn des Termins): „Vormittag“ bis 12:00, „Mittag“ 11:30–14:00, „Nachmittag“ ab 13:00
- „Widerspruch erfassen“ erscheint nur bei bestehender Einwilligung
- Kostenvergleich „Bisherige Lösung vs. Tresen AI“ auf Start: Vergleichswert trägt Inhaber·in/Admin ein (RLS + Spaltenrecht), daneben der eigene Tarif; günstigere bisherige Lösung wird ehrlich als Mehrkosten gezeigt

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

### 17. Fehler aus dem Review
- Demo-Modell versteht Terminauswahl in kurzen Antworten („die 2 bitte“, „nehme 3“, „2 passt“, „lieber die zweite“, Uhrzeiten); Zustimmung gilt nur für die zuletzt gestellte Frage; nicht verstandene Auswahl → Termine erneut anbieten statt Übergabe; mehrere Themen in einer Nachricht werden alle beantwortet (Unit-Tests)
- Gesprächskopf: Name nicht abgeschnitten (1280 px und 375 px), Status neben dem Namen, eine Hauptaktion + ⋯-Menü; keine Rückgabe an die Assistenz bei abgeschlossenen Gesprächen
- Budget und Kostenaufstellung aus denselben Nutzungsdaten (Summe = Budgetverbrauch); „Anmeldungen abgeschlossen“ mit identischem Zeitraumfilter in der Liste; Seed-Daten stimmig
- Testchat-Titel nach Kanal, Rechtstexte ohne Zirkelverweis, keine Entwicklerhinweise in der UI, kürzere Quellen-Labels

### 18. WhatsApp-Ersparnis
- Neben der Arbeitszeit: Anzahl der von Kund·innen begonnenen Gespräche (Service-Fenster) vs. Marketing-Vorlagen und die Ersparnis nach Meta-Preisen (Marketing, Utility/Service, Freikontingent) – Preise als Konfiguration, nicht im Code; Instagram/Messenger kostenlos

### 19. Neue Navigation
- 7 Punkte: Start, Gespräche, Termine, Kontakte, Kunden zurückholen, Assistentin, Einstellungen; alte Pfade leiten weiter
- Start: 4 Kennzahlen, „Braucht deine Aufmerksamkeit“ (max. 5), Rest hinter „Mehr Details“
- Kontakte vereint Mitgliedschaften und Datenschutz (Filter, Aktionen in der Kontaktkarte); Aufbewahrung in Einstellungen
- Kunden zurückholen als Schritt-Assistent (Wen? → Text → Tempo → Vorschau mit Kosten → Starten)
- Assistentin: Fragebogen „Über dein Studio“ mit Beispielen + Testchat
- Überall „du“ (App, Landingpage, Systemtexte, Assistenz-Standard); E2E-Tests für Navigation und Assistenten

### 20. Kanäle für Nicht-Techniker
- Eine Karte je Kanal (WhatsApp, Instagram, Messenger, Website-Chat) mit Status und genau einem Button
- Technische Zugangsdaten werden automatisch angelegt und nur unter „Erweitert“ gezeigt
- Website-Chat: Code kopieren + Kurzanleitung WordPress/Wix/Jimdo; fehlende Voraussetzungen als ein freundlicher Satz

### 21. Ruhigere Oberfläche
- Erklärtexte ein Satz, Details in ⓘ/„Mehr erfahren“; max. 4 Statusfarben; weniger Badges/Rahmen
- Schmaler Demo-Hinweis, Demo-Aktionen gebündelt in einem Demo-Menü (nur im Demo-Modus)
- Leere Zustände mit genau einem nächsten Schritt; Onboarding max. 4 Schritte, danach Checkliste „Noch offen“ auf Start
- Alle neuen Seiten bei 375 px ohne horizontales Scrollen

### 22. README
- Selbstregistrierung, Architektur-Kurzfassung und Tabelle „Simuliert vs. angebunden“ (Chatwoot, Claude Haiku, Stripe) auf Ist-Stand

### 16. Pilot-Bereitschaft
- E2E-Szenarien für den gesamten Fluss (Chatwoot-Webhook gegen Mock-Server, Übergabe, Kampagne, Onboarding)
- Doku: README, DEMO.md, ARCHITECTURE.md auf Endstand; `docs/PILOT.md` Checkliste
- HANDOFF.md als geordnete Go-Live-Checkliste
