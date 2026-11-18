# Demo-Ablauf Tresen AI (8–10 Minuten)

Für Vorführungen bei Inhaber·innen – mit einem Demo-Betrieb je Buchungsmodell (Fitness, Friseur, Restaurant, Hotel, Handwerk). Alle Daten sind fiktiv; es werden **keine** echten Nachrichten,
Verträge oder Zahlungen ausgelöst – das zeigt der schmale gelbe Hinweis oben auf jeder Seite.

## Vorbereitung (~3 Minuten)

```bash
pnpm db:start && scripts/local-env.sh demo && pnpm db:seed
pnpm dev                                   # http://localhost:3000
# optional, für den Inbox-Teil:  scripts/dev-up.sh   (Chatwoot CE auf http://localhost:3100)
```

- Anmelden als `inhaber@studio-nord.test` mit dem Passwort aus `SEED_STAFF_PASSWORD` (`.env.local`, lokal von `scripts/local-env.sh` erzeugt; auf Render im Dashboard) – Inhaber·in zweier Fitnessstudios und je eines Demo-Betriebs für Friseur, Restaurant, Hotel und Handwerk
- Bildschirm teilen? **Start → „Präsentationsmodus“** blendet Namen aus
- Zurücksetzen jederzeit: Seitenleiste → **Demo-Menü → „Demo zurücksetzen“**

---

## 1. Landingpage & Preise (45 s)
- Abmelden oder privates Fenster: `http://localhost:3000` – branchenneutrale Startseite mit 14 Branchen-Kacheln; eine Unterseite öffnen (z. B. `/hotel`: Schmerzpunkte, Beispiel-Chat, Rechenbeispiel). Tarife **Start 249 €** und **Pro 449 €**
  (aus der Datenbank), Kette −20 % je weiterem Betrieb, inklusives Nutzungsbudget.

## 2. Start (1 min) – im Fitness-Demo „Demo-Studio Nord“
- Vier Zahlen: **Neue Anfragen**, **Gebuchte Termine**, **Wartet auf dich**, **Ersparnis**.
- **Braucht deine Aufmerksamkeit**: Jonas wartet auf eine Antwort, Felix' Anmeldung ist unklar – ein Klick führt hin.
- **Noch offen**: Was zur Einrichtung fehlt (z. B. das Abo).
- **Mehr Details**: KI-Quote, Antwortzeit, Budget, **Ersparnis** mit Monatshochrechnung (Arbeitszeit + WhatsApp:
  Gespräche, die Kund·innen selbst beginnen, kosten im Service-Fenster nichts – als Werbe-Nachricht wären es 0,1131 € je
  Gespräch). „Gespart“ und „Deine Werbekosten“ stehen getrennt.

## 3. Assistentin & Testchat (2 min)
1. **Assistentin**: Fragebogen „Über deinen Betrieb“ – eine Frage pro Feld mit Beispiel, speichert automatisch („Gespeichert“).
2. Rechts im **Testchat**: „Wann habt ihr am Wochenende auf und was kostet ein Abo?“ → beide Fragen werden beantwortet.
3. (Fitness-Demo) „Ich möchte ein Probetraining buchen.“ → „Morgen Nachmittag“ → „die 2 bitte“ → „Ja“ → gebucht.
4. Das ist eine **Testbuchung**: Sie blockiert keinen echten Termin und erscheint nicht unter **Termine**
   (dort: Uhrzeit + Name im Wochenraster, Details per Klick; mobil beginnt die Liste mit „Heute“).

## 4. Gespräche & Übergabe (1 min)
1. **Gespräche → „Testkontakt“** (z. B. Instagram) → **Testchat** – Titel und Farben passen zum Kanal.
2. „Ich möchte mit einem Mitarbeiter sprechen.“ → Status **Team erforderlich** (orange).
3. **Übernehmen** → die Assistentin schweigt; ⋯ → „An Assistentin zurückgeben“.
4. Mit verbundener Team-Inbox erscheint das Gespräch dort mit Label, Team „Empfang“ und Notiz zum Grund.

## 5. Kunden zurückholen (1 min 30 s)
1. **Wen?** „Mitglieder, die länger nicht da waren – seit 60 Tagen“ (optional: Liste aus Excel importieren).
2. **Welcher Text?** freigegebener Text mit Vorschau („Hallo Anna, …“).
3. **Wie viele pro Tag?** z. B. 25.
4. **Vorschau**: 3 Personen, geschätzte Kosten, Dauer; Omar (keine Einwilligung) fehlt bewusst, Greta war kürzlich da.
5. **Starten** → heute gesendet (Demo: nur im Verlauf sichtbar). Unter **Gespräche** steht die Nachricht als „Kampagne“,
   Status „Wartet auf Antwort“. Ein zweiter Versuch im selben Quartal erklärt, warum niemand dabei ist
   („… schon in diesem Quartal angeschrieben – nächste Möglichkeit ab 1. Januar“).

## 6. Kontakte & Datenschutz (45 s)
- **Kontakte**: Filter Interessent·in, Mitglied, Link gesendet, Status unklar.
- Kontaktkarte: Anmeldung, Erinnerungen/Werbung mit **„Einwilligung erfassen“** (Pflicht: „Wie erhalten?“, Nachweis mit
  Zeitpunkt) und „Widerspruch erfassen“, **Export** und **Anonymisieren**.
- Demo-Menü → **„24 Stunden simulieren“**: fällige Erinnerung wird genau einmal gesendet.

## 7. Einstellungen & Kanäle (1 min)
- **Kanäle**: eine Karte je Kanal. WhatsApp, Instagram und Website-Chat sind verbunden (fiktive Nummer/Profil/Website),
  Messenger → „Verbinden“ (simuliert). **Trennen** fragt vorher nach.
  **Website-Chat** trennen und neu verbinden → „Code noch nicht eingebaut“ bis zur ersten Nachricht; „Code kopieren“ +
  Anleitung für WordPress, Wix, Jimdo.
- **Team** → „Teammitglied einladen“ (Demo: Link zum Kopieren statt E-Mail) → Link im privaten Fenster öffnen,
  Namen und Passwort festlegen → Mitglied erscheint; entfernen mit Bestätigung.
- **Tarif & Budget**, **Datenaufbewahrung**; technische Felder nur unter **Erweitert** (eingeklappt).
- Echter Durchlauf gegen Chatwoot CE: `APP_URL=http://localhost:3005 pnpm exec tsx scripts/chatwoot-smoke.ts`
  (siehe deploy/README.md).

## 8. Andere Branchen – ein Demo-Betrieb je Buchungsmodell (3 min)

Seitenleiste → **Betrieb** wechseln. Navigation und Begriffe ändern sich mit der Branche.

| Demo-Betrieb | Zeigen | Im Testchat (Gespräche → Testkontakt → Testchat) |
|---|---|---|
| **Demo-Salon Schnittpunkt** (Slot) | „Stylist·innen“ Lena und Mira mit Zeiten | „Ich möchte nächste Woche nachmittags einen Haarschnitt.“ → „1“ → „Ja“ |
| **Demo-Restaurant Lindenhof** (Slot, Tische) | „Tische“ mit Plätzen, „Reservierungen“ | „Habt ihr Freitag um 19 Uhr einen Tisch für 4?“ → nur Tische mit mindestens 4 Plätzen → „1“ → „Ja“ |
| **Demo-Hotel am See** (Stay) | „Buchungen“ = Belegungsplan über 14 Tage, „Zimmer“, „Gäste“ | „Habt ihr vom 20. bis 22. ein Doppelzimmer für 2 Personen frei?“ → „1“ → „Ja“ → im Belegungsplan gestrichelt als **Test** |
| **Demo-Handwerk Meister Klein** (Lead) | „Anfragen“ statt Kalender (Neu · In Arbeit · Erledigt), Hinweis auf Start | „Unsere Heizung macht komische Geräusche.“ → Name → Anfrage erscheint unter „Anfragen“ → „Übernehmen“ → „Erledigt“ |

- **Eigene Buchungssoftware:** im Demo-Salon unter Assistentin → Verhalten einen Link eintragen (z. B. `https://buchung.example.test/salon`) –
  Kalender und „Stylist·innen“ verschwinden, im Testchat verschickt die Assistentin den Link. Danach den Link wieder leeren.
- Testbuchungen und Testanfragen blockieren nichts Echtes und verschwinden nach 24 Stunden.

## 9. Betriebswechsel & Self-Service (1 min)
- Seitenleiste → **Betrieb: Demo-Studio Süd** – eigene Assistentin „Nova“ in Sie-Form, eigene Daten.
- `/registrieren` → Branche wählen (Kacheln mit Suche; von einer Unterseite kommt man mit vorgewählter Branche) → vier Schritte (Betrieb · Kanäle · Über deinen Betrieb · Ausprobieren), jederzeit „Später weitermachen“.

---

## 10. Neu: rund um den Termin, Sprachen, Präsentationsmodus (2 min)

1. **Verschieben und absagen:** Im Testchat einen Termin buchen, dann „Kann ich den Termin verschieben?“ → neuer Termin → der alte wird erst danach abgesagt. Danach „Ich muss absagen“ → Rückfrage → „Ja“.
2. **Warteliste:** Nach einem ausgebuchten Tag fragen → die Assistentin bietet die Warteliste an; offene Einträge stehen über dem Kalender.
3. **Sprachen:** „Hello, do you offer gift vouchers?“ → KI-Hinweis und Übergabe auf Englisch; die Kundenkarte zeigt die Sprache. (Inhaltliche Antworten in anderen Sprachen kommen vom echten Modell – die Demo sagt das ehrlich.)
4. **Öffnungszeiten:** Einstellungen → „Öffnungszeiten & Feiertage“ ausfüllen → die Übergabe nennt, wann das Team wieder da ist.
5. **Präsentationsmodus:** Auf „Start“ einschalten – Namen, Telefonnummern und E-Mail-Adressen sind in der ganzen App ausgeblendet, auch in Nachrichten. Ideal für Beamer und Videocall.

Öffentliche Demo (`PUBLIC_DEMO=true`): „Demo ansehen“ ohne Passwort; Einladungen, Verbindungen und Ähnliches sind dort gesperrt, die Daten werden stündlich zurückgesetzt.

## Häufige Fragen
- **Datenschutz?** Hosting in DE/EU, KI-Offenlegung, Abmeldung jederzeit, Export/Anonymisierung pro Kontakt (Kontaktkarte), AVV.
- **Welche KI?** Claude Haiku (Anthropic), serverseitig, nur mit Freigabe; ohne Freigabe deterministische Antworten.
- **Eigene Buchungssoftware?** Link eintragen – die Assistentin verschickt ihn. Sonst der eingebaute Kalender bzw. Belegungsplan; Magicline (Fitness) folgt mit API-Zugang.
- **Welche Branchen?** 30 Pakete in drei Buchungsmodellen (Termin/Tisch, Aufenthalt/Miete, Anfrage). Medizin und Physiotherapie bewusst nicht.
- **Kosten außer dem Tarif?** Im Budget enthalten (60 € / 150 €); bei Überschreitung je nach Einstellung Werbung pausieren oder Mehrverbrauch zahlen.

## Falls etwas hakt
- „Zu viele Anmeldeversuche“: Dev-Server neu starten (Limit im Speicher).
- Keine freien Termine: anderen Tag nennen („nächste Woche nachmittags“).
- Zustand verwirrend: **Demo-Menü → „Demo zurücksetzen“**.
