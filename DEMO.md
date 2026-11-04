# Demo-Ablauf (5–7 Minuten)

Alle Daten sind fiktiv. Es werden **keine** echten Nachrichten, Verträge oder Zahlungen ausgelöst – das zeigt das gelbe Banner auf jeder Seite.

## Vorbereitung (vor dem Termin, ~2 Minuten)

```bash
pnpm db:start                 # Docker muss laufen
scripts/local-env.sh demo
pnpm db:seed                  # oder in der App: Sidebar → „Demo zurücksetzen“ (nur Inhaber·in)
pnpm dev                      # http://localhost:3000
```

Anmelden als `inhaber@studio-nord.test` / `tresen-demo-2026`. Browserfenster auf Laptopbreite (≥ 1280 px), damit Liste, Verlauf und Kundenkarte nebeneinander stehen.

> Tipp: Den Simulator öffnen Sie über **Nachrichten → Gespräch → „Simulator öffnen“**. Die Schnellantworten unten im Simulator enthalten alle Sätze dieses Ablaufs.

---

## 1. Übersicht (30 s)
- Kennzahlen: neue Anfragen, „Warten auf Team“, gebuchte Probetrainings, abgeschlossene Anmeldungen.
- Nächste Termine, letzte Ereignisse.
- Kosten getrennt nach Modell / WhatsApp / Sonstiges – **ausdrücklich als Beispielrechnung** gekennzeichnet.

## 2. Frage als Kund·in → Antwort aus dem Wissen (45 s)
1. **Nachrichten → „Testkontakt“ → Website**. Es entsteht ein fiktiver Kontakt.
2. **Simulator öffnen** → „Wann habt ihr geöffnet?“
3. Zeigen: Die Assistenz „Tresa“ stellt sich **als KI** vor und antwortet wörtlich aus *Wissen & Regeln*.

## 3. Probetraining buchen → Kalender (1 min 30 s)
1. „Hallo, ich möchte ein Probetraining buchen.“ → Die Assistenz fragt nach Tag und Tageszeit.
2. „Morgen Nachmittag“ (falls morgen Sonntag ist: „Montag nachmittags“) → bis zu **drei** freie Termine.
3. „1“ → Zusammenfassung mit Datum, Uhrzeit, Leistung, Trainer·in und Rückfrage.
4. „Ja“ → erst **nach** dem Speichern in der Datenbank: „Dein Termin ist bestätigt“.
5. Simulator schließen → **Kundenkarte**: „Nächster Termin“.
6. **Kalender** → Termin im Wochenraster der Trainerin/des Trainers (Filter oben). Klick auf den Termin → Details, Link zum Gespräch.

*Hintergrund für Rückfragen:* Überschneidungen verhindert PostgreSQL (Exclusion Constraint); doppelte Bestätigungen erzeugen keine zweite Buchung.

## 4. Mitgliedschaft und Erinnerung (1 min 30 s)
1. Im selben Gespräch: „Was kostet eine Mitgliedschaft?“ → Preise aus dem Wissen + Angebot des Links.
2. „Ja, schick mir den Link.“ → persönlicher Link + Frage, ob **einmal** erinnert werden darf.
3. „Ja“ → Einwilligung gespeichert.
4. Link im Simulator anklicken → Demo-Anmeldeseite (Hinweis: keine Zahlung, kein Vertrag) → **„Abschluss simulieren“**.
5. **Mitgliedschaften**: Status „Anmeldung abgeschlossen“, Erinnerung „Storniert – Anmeldung abgeschlossen“; Kontakt ist jetzt Mitglied.
6. **„24 Stunden simulieren“** → für diesen Kontakt wird nichts gesendet.

*Optionaler Kontrast (30 s):* Der Seed-Kontakt **Miriam Yilmaz** hat eingewilligt, aber nicht abgeschlossen. „24 Stunden simulieren“ → genau **eine** Erinnerung („Gesendet“). Erneut drücken → „0 gesendet“.

## 5. Übergabe an das Team (1 min)
1. Neuer Testkontakt oder bestehendes Gespräch → Simulator: „Ich möchte mit einem Mitarbeiter sprechen.“
2. Status **„Team erforderlich“** (Badge, Übersicht).
3. **„Übernehmen“** → „Vom Team übernommen“; die Assistenz schweigt (im Simulator eine Frage stellen – keine KI-Antwort).
4. Als Team antworten (Eingabefeld unten).
5. **„An Assistenz zurückgeben“** – nur durch diese ausdrückliche Aktion.

## 6. Abmeldung (30 s)
1. Simulator: „Bitte keine weiteren Nachrichten.“ → **einmalige** Bestätigung.
2. Kundenkarte: „Abgemeldet – keine Erinnerungen“; geplante Erinnerungen sind storniert.
3. Optional: danach „Wann habt ihr geöffnet?“ → wird trotzdem beantwortet (eigene Anfrage).

## 7. Abschluss (30 s)
- **Wissen & Regeln**: Texte und Schalter (Assistenz an/aus, eine Erinnerung, Massenversand fest aus).
- **Datenschutz**: Export und Anonymisierung pro Kontakt, Aufbewahrungsfrist (vom Studio festzulegen).

---

## Fragen an das Studio nach der Demo
1. Modell: `gpt-4o-mini` oder `gpt-4.1-mini` – oder vorerst ohne externes Modell?
2. Soll die einmalige Erinnerung genutzt werden, mit welchem Text und welcher Wartezeit?
3. Welche Studiosoftware führt die Trainerkalender (für `SchedulingProvider`)?
4. Welcher Anbieter wickelt die Online-Anmeldung ab und liefert er Rückmeldungen (Webhook)?
5. WhatsApp Business-Konto/Telefonnummer und Zugang zur Cloud API?
6. Aufbewahrungsfristen und Ansprechpartner für Datenschutzanfragen (siehe docs/PRIVACY.md, Abschnitt 14).

## Falls etwas hakt
- Login „Zu viele Anmeldeversuche“: Dev-Server neu starten (In-Memory-Limit).
- Keine freien Termine: anderen Tag nennen („nächste Woche nachmittags“).
- Zustand verwirrend: Sidebar → **„Demo zurücksetzen“**.
