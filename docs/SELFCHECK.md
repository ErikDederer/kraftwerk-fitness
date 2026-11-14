# Selbstprüfung vor dem Abschluss

Stand: 14. November 2026, auf dem Stand von PR 53 (alles davor ist in `dev`), frische Datenbank (`pnpm db:reset`).
Screenshots: `docs/selfcheck/` (nur fiktive Demo-Daten).

| # | Prüfpunkt | Ergebnis | Beleg |
|---|---|---|---|
| 1 | `/` branchenneutral; alle Branchen-Unterseiten ohne Login; Lighthouse mobil ≥ 90 | ✅ | Lighthouse 13.6 gegen Production-Build: `/`, `/hotel`, `/handwerk` je 100/100/100/100 (Performance, Barrierefreiheit, Best Practices, SEO). E2E „alle 14 ohne Anmeldung erreichbar“. `01-start-1280.png`, `01-hotel-375.png` |
| 2 | Neue Registrierung als Friseur: Branche → Fragebogen → Testchat bucht einen Termin, ≤ 4 Schritte | ✅ | E2E „Neuer Friseur … in vier Schritten“ (`e2e/auth.spec.ts`): Schritt 1 von 4 bis 4 von 4, Buchung bestätigt |
| 3 | Demo-Hotel: Navigation „Buchungen/Gäste/Zimmer“, Testchat bucht 2 Nächte, Belegungsplan zeigt sie als Test | ✅ | E2E `e2e/stay.spec.ts`; `03-hotel-testchat.png`, `03-hotel-belegungsplan.png` (gestrichelter Balken „Test“) |
| 4 | Demo-Restaurant: Tisch für 4; Demo-Handwerk: kein Kalender, Anfrage entsteht | ✅ | E2E `e2e/booking.spec.ts`, `e2e/leads.spec.ts`; `04-restaurant-tisch.png`, `04-handwerk-anfrage.png`, `04-handwerk-anfragen.png` |
| 5 | Kundin schreibt auf Türkisch → Antwort auf Türkisch aus deutschem Wissen | ◐ | **Ohne Modell-Schlüssel nicht vollständig nachweisbar.** Belegt: Sprache wird erkannt und gespeichert, KI-Hinweis, Abmeldung, Übergabe und Gesundheitshinweis kommen auf Türkisch, „Evet“ gilt als Zustimmung, das Modell erhält die Anweisung „antworte auf Türkisch, Wissen ist deutsch“ (`tests/db/multilingual.test.ts`). Das Demo-Modell sagt ehrlich, dass es inhaltlich nur Deutsch kann (`05-tuerkisch.png`). Die eigentliche Übersetzung leistet das freigegebene Modell – nach H5 einmal in der Testumgebung prüfen |
| 6 | Terminerinnerung, Umbuchung und Absage im Chat; Warteliste greift | ✅ | `tests/db/reminders-reschedule.test.ts` (20), `tests/db/waitlist.test.ts` (11), E2E `e2e/reminders.spec.ts`; `06-verschoben.png`, `06-abgesagt.png`. Dabei gefunden und behoben: „übernächste Woche“ wurde nicht verstanden |
| 7 | `grep` in `src/`: „Studio“, „Trainer“, „Probetraining“, „Mitglied“ nur im Fitness-Paket/Seed | ✅ | Treffer nur in `src/server/demo/*` (Seed) und als Beispiele in Kommentaren (`branch-schema.ts`, `voice.ts`); `database.types.ts` ausgenommen |
| 8 | Large-Seed: Gespräch mit 3.000 Nachrichten öffnet < 2 s | ✅ | CI-Schritt „Lasttest (1 Gespräch mit 3.000 Nachrichten, 10.000 Kontakte, 500 Gespräche)“ grün bei jedem PR (`e2e/performance.spec.ts`) |
| 9 | Jeder Konnektor aus Phase B: Vertragstests grün, Einstellungen zeigen Status, HANDOFF-Eintrag | ◐ | Erfüllt für Modelle (Anthropic, OpenAI), Stripe, Google Kalender, Microsoft 365, E-Mail, Meta: Vertragstests gegen Fixtures, Status unter Einstellungen → Verbindungen (`09-verbindungen.png`), Einträge H5/H7/H11/T3/T17. **Nicht erfüllt:** Shore, Beds24, Apaleo, resmio, Quandoo sind nur vorbereitet (kein Client, `docs/INTEGRATIONS.md`); Magicline nur Anmeldestatus; Telefonie nur Schnittstelle (so beauftragt); Anzahlungen (Aufgabe 63) warten auf eine Entscheidung |
| 10 | axe ohne kritische Befunde; 375 px ohne horizontales Scrollen | ✅ | `e2e/a11y.spec.ts`, `e2e/a11y-branches.spec.ts` (alle Seiten in allen fünf Demo-Betrieben), Landingpages in `e2e/auth.spec.ts`. Dabei gefunden und behoben: Wochenplan war ohne Inhalt nicht per Tastatur erreichbar |

Zusätzlich geprüft: Präsentationsmodus für die ganze App (`extra-praesentationsmodus.png`), öffentliche Demo
(`e2e/public-demo.spec.ts` gegen einen Server mit `PUBLIC_DEMO=true`), Wiederherstellung aus der Sicherung
(`pnpm backup:check`), Testumgebung (`scripts/staging-check.sh`).

## Was „◐“ bedeutet

- **Punkt 5** ist kein Fehler der App, sondern eine Grenze der Prüfung ohne Zugangsdaten. Sobald ein Modell freigegeben
  ist: in der Testumgebung auf Türkisch nach Preisen fragen und die Antwort mit dem Wissen vergleichen.
- **Punkt 9** ist für die Branchensoftware bewusst offen: Clients ohne Doku und Testkonto wären geraten. Bis dahin
  schützt der externe Buchungslink vor Doppelbuchungen.
