# Demo-Ablauf Tresen AI (8–10 Minuten)

Für Vorführungen bei Studio-Inhaber·innen. Alle Daten sind fiktiv; es werden **keine** echten Nachrichten,
Verträge oder Zahlungen ausgelöst – das zeigt der schmale gelbe Hinweis oben auf jeder Seite.

## Vorbereitung (~3 Minuten)

```bash
pnpm db:start && scripts/local-env.sh demo && pnpm db:seed
pnpm dev                                   # http://localhost:3000
# optional, für den Inbox-Teil:  scripts/dev-up.sh   (Chatwoot CE auf http://localhost:3100)
```

- Anmelden als `inhaber@studio-nord.test` / `tresen-demo-2026` (Inhaber·in einer fiktiven Kette mit zwei Studios)
- Bildschirm teilen? **Start → „Präsentationsmodus“** blendet Namen aus
- Zurücksetzen jederzeit: Seitenleiste → **Demo-Menü → „Demo zurücksetzen“**

---

## 1. Landingpage & Preise (45 s)
- Abmelden oder privates Fenster: `http://localhost:3000` – Nutzen, Ablauf, Tarife **Start 249 €** und **Pro 449 €**
  (aus der Datenbank), Kette −20 % je weiterem Studio, inklusives Nutzungsbudget.

## 2. Start (1 min)
- Vier Zahlen: **Neue Anfragen**, **Gebuchte Termine**, **Wartet auf dich**, **Ersparnis**.
- **Braucht deine Aufmerksamkeit**: Jonas wartet auf eine Antwort, Felix' Anmeldung ist unklar – ein Klick führt hin.
- **Noch offen**: Was zur Einrichtung fehlt (z. B. das Abo).
- **Mehr Details**: KI-Quote, Antwortzeit, Budget, **Ersparnis** mit Monatshochrechnung (Arbeitszeit + WhatsApp:
  Gespräche, die Kund·innen selbst beginnen, kosten im Service-Fenster nichts – als Werbe-Nachricht wären es 0,1131 € je
  Gespräch). „Gespart“ und „Deine Werbekosten“ stehen getrennt.

## 3. Assistentin & Testchat (2 min)
1. **Assistentin**: Fragebogen „Über dein Studio“ – eine Frage pro Feld mit Beispiel, speichert automatisch („Gespeichert“).
2. Rechts im **Testchat**: „Wann habt ihr am Wochenende auf und was kostet ein Abo?“ → beide Fragen werden beantwortet.
3. „Ich möchte ein Probetraining buchen.“ → „Morgen Nachmittag“ → „die 2 bitte“ → „Ja“ → gebucht.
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

## 8. Studio-Wechsel & Self-Service (1 min)
- Seitenleiste → **Studio: Demo-Studio Süd** – eigene Assistentin „Nova“ in Sie-Form, eigene Daten.
- `/registrieren` → vier Schritte (Studio · Kanäle · Über dein Studio · Ausprobieren), jederzeit „Später weitermachen“.

---

## Häufige Fragen
- **Datenschutz?** Hosting in DE/EU, KI-Offenlegung, Abmeldung jederzeit, Export/Anonymisierung pro Kontakt (Kontaktkarte), AVV.
- **Welche KI?** Claude Haiku (Anthropic), serverseitig, nur mit Freigabe; ohne Freigabe deterministische Antworten.
- **Studiosoftware?** Eigener Kalender oder Magicline (Anbindung folgt mit API-Zugang).
- **Kosten außer dem Tarif?** Im Budget enthalten (60 € / 150 €); bei Überschreitung je nach Einstellung Werbung pausieren oder Mehrverbrauch zahlen.

## Falls etwas hakt
- „Zu viele Anmeldeversuche“: Dev-Server neu starten (Limit im Speicher).
- Keine freien Termine: anderen Tag nennen („nächste Woche nachmittags“).
- Zustand verwirrend: **Demo-Menü → „Demo zurücksetzen“**.
