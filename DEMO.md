# Demo-Ablauf Tresen AI (8–10 Minuten)

Für Vorführungen bei Studio-Inhaber·innen. Alle Daten sind fiktiv; es werden **keine** echten Nachrichten,
Verträge oder Zahlungen ausgelöst – das zeigt das gelbe Banner auf jeder Seite.

## Vorbereitung (~3 Minuten)

```bash
pnpm db:start && scripts/local-env.sh demo && pnpm db:seed
pnpm dev                                   # http://localhost:3000
# optional, für den Inbox-Teil:  scripts/dev-up.sh   (Chatwoot CE auf http://localhost:3100)
```

- Anmelden als `inhaber@studio-nord.test` / `tresen-demo-2026` (Inhaber·in einer fiktiven Kette mit zwei Studios)
- Bildschirm teilen? **Übersicht → „Präsentationsmodus“** blendet Namen aus
- Zurücksetzen jederzeit: Seitenleiste → **„Demo zurücksetzen“**

---

## 1. Landingpage & Preise (45 s)
- Abmelden oder privates Fenster: `http://localhost:3000` – Nutzen, Ablauf, Tarife **Start 249 €** und **Pro 449 €**
  (aus der Datenbank), Kette −20 % je weiterem Studio, inklusives Nutzungsbudget.

## 2. Übersicht (1 min)
- Kennzahlen: neue Anfragen, „Warten auf Team“, Probetrainings, Anmeldungen.
- **Von der KI gelöst**, **Antwortzeit**, **Kampagnen**, **Budget verbraucht** (Demo-Werte ~35 %).
- **WhatsApp-Ersparnis**: Antworten × Minuten je Antwort × Stundensatz – Annahmen sind sichtbar und hier einstellbar.

## 3. Kund·in schreibt → Antwort → Probetraining (2 min)
1. **Nachrichten → „Testkontakt“ → „Simulator öffnen“** (oder echte Inbox, siehe 7).
2. „Wann habt ihr geöffnet?“ → die Assistenz **Tresa** stellt sich als KI vor und antwortet nur aus *Wissen & Regeln*.
3. „Hallo, ich möchte ein Probetraining buchen.“ → „Morgen Nachmittag“ → „1“ → „Ja“ → gebucht (erst nach dem Speichern).
4. **Kalender**: Termin erscheint; Überschneidungen verhindert die Datenbank.

## 4. Übergabe an das Team (1 min)
1. „Ich möchte mit einem Mitarbeiter sprechen.“ → Status **Team erforderlich**.
2. Mit verbundener Team-Inbox erscheint das Gespräch dort mit Label `team-erforderlich`, Team-Zuweisung und Notiz zum Grund.
3. Antwortet das Team, schweigt die Assistenz; „pending“ in der Inbox gibt zurück an die KI.

## 5. Reaktivierung mit Einwilligung (1 min 30 s)
1. **Kampagnen**: Tarif & Budget, freigegebene Vorlage `reaktivierung_herbst`.
2. Optional: **Kontakte importieren** (CSV mit Spalten Name, Telefon, Einwilligung) – Abmeldungen bleiben immer bestehen.
3. **Kampagne anlegen** („Letzter Besuch länger her als 60 Tage“) → 3 Empfänger·innen; Omar (keine Einwilligung) und
   Greta (kürzlich da) fehlen bewusst.
4. **Starten** → erstes Paket gesendet (Demo: nur im Verlauf sichtbar). Zweite Kampagne im selben Quartal → 0 gesendet.
5. Budgetregel: „Marketing stoppen“ oder „nach Verbrauch“ – **Antworten an Kund·innen laufen immer weiter.**

## 6. Studio-Wechsel & Mandantentrennung (30 s)
- Seitenleiste → **Studio: Demo-Studio Süd** – eigene Assistenz „Nova“ in Sie-Form, eigene Daten.
  `team@studio-sued.test` sieht ausschließlich Studio Süd.

## 7. Kanäle, Team-Inbox, KI-Agenten (1 min, optional mit `scripts/dev-up.sh`)
- **Kanäle**: Verbindung zur Team-Inbox (Account, Bot-Token verschlüsselt, Webhook-URL nur einmal sichtbar).
- Echter Durchlauf gegen Chatwoot CE: `APP_URL=http://localhost:3005 pnpm exec tsx scripts/chatwoot-smoke.ts`
  (siehe deploy/README.md).
- **KI-Agenten (MCP)**: Zugang erzeugen → externe Agenten nutzen dieselben Werkzeuge (Wissen, CRM, Termine, Antworten).

## 8. Self-Service (1 min)
- `/registrieren` → Studio & Tarif → Team-Inbox einrichten (Demo: simuliert) → Wissen → Testchat → Abo (Stripe, sobald eingerichtet).

---

## Häufige Fragen
- **Datenschutz?** Hosting in DE/EU, KI-Offenlegung, Abmeldung jederzeit, Export/Anonymisierung pro Kontakt (Seite *Datenschutz*), AVV.
- **Welche KI?** Claude Haiku (Anthropic), serverseitig, nur mit Freigabe; ohne Freigabe deterministische Antworten.
- **Studiosoftware?** Eigener Kalender oder Magicline (Anbindung folgt mit API-Zugang).
- **Kosten außer dem Tarif?** Im Budget enthalten (60 € / 150 €); bei Überschreitung je nach Einstellung Stopp oder Abrechnung nach Verbrauch.

## Falls etwas hakt
- „Zu viele Anmeldeversuche“: Dev-Server neu starten (Limit im Speicher).
- Keine freien Termine: anderen Tag nennen („nächste Woche nachmittags“).
- Zustand verwirrend: **„Demo zurücksetzen“**.
