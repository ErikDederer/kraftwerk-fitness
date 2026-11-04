# Pilot-Checkliste – Tresen AI

Ziel des Piloten: 1–3 Studios nutzen Tresen AI 6–8 Wochen im Echtbetrieb mit echten Kanälen.
Voraussetzung ist die abgearbeitete Go-Live-Reihenfolge in [HANDOFF.md](../HANDOFF.md).

## A. Vor dem ersten Pilotstudio (Betreiber)

- [ ] Server, DNS, TLS: `https://app.<domain>/api/health` → `{"status":"ok"}`, `https://inbox.<domain>/api` → Version `*-ce`
- [ ] Supabase Pro (EU): alle Migrationen eingespielt (`supabase db push`), Backups/PITR aktiv, Auth-Mails (SMTP) getestet
- [ ] Chatwoot: Super-Admin, Branding (`branding.rb`), Registrierung aus, Platform-App-Token in `app.env`
- [ ] Nächtliches Backup läuft (`deploy/backups/` füllt sich), **Wiederherstellung einmal getestet**, Offsite-Kopie (H9)
- [ ] `CRON_SECRET` gesetzt; Cron-Container läuft (`docker compose logs cron` ohne Fehler)
- [ ] `APP_ENCRYPTION_KEY` sicher verwahrt (Passwort-Manager) – ohne ihn sind gespeicherte Bot-Tokens unlesbar
- [ ] Sprachmodell freigegeben (H5) oder bewusst im Mock-Betrieb gestartet
- [ ] Stripe in Sandbox Ende-zu-Ende geprüft (Checkout → Webhook → Status „aktiv“), dann Live-Schlüssel (H7)
- [ ] Rechtstexte veröffentlicht (Impressum, Datenschutzerklärung, AGB), AVV-Vorlage bereit (R1, H10)
- [ ] Monitoring: Uptime-Check auf `/api/health` (z. B. Uptime Kuma/Better Stack), Alarm per E-Mail/Telefon

## B. Je Pilotstudio (gemeinsam mit dem Studio, ~60 Minuten)

- [ ] AVV unterschrieben; Ansprechpartner·in für Datenschutz benannt
- [ ] Registrierung über `/registrieren`, Tarif gewählt, Einrichtung `/onboarding` vollständig
- [ ] Team-Inbox eingerichtet; Inhaber·in hat sich in der Inbox angemeldet (Passwort gesetzt)
- [ ] Team eingeladen (Rollen in der Inbox); Team „Empfang“ legt die Einrichtung automatisch an (prüfen unter **Einstellungen → Erweitert**)
- [ ] WhatsApp per Embedded Signup verbunden; Instagram/Messenger/Website-Chat nach Bedarf
- [ ] In jeder Inbox unter „Bot“ die **Tresen Assistenz** ausgewählt
- [ ] **Assistentin → Über dein Studio** vollständig (alle sieben Fragen) und im Testchat ausprobiert; Checkliste „Noch offen“ auf **Start** leer
- [ ] Studio-Profil: Name, Name der Assistenz, Anrede (du/Sie); Trainer·innen/Zeiten bzw. CRM gewählt
- [ ] Datenschutzhinweis im WhatsApp-Profil/auf der Website verlinkt (KI-Einsatz, Abmeldung)
- [ ] Optional **Kunden zurückholen**: Text bei Meta eingereicht und freigegeben, Import nur mit dokumentierter Einwilligung

## C. Abnahmetests im Echtbetrieb (mit eigener Testnummer)

| # | Szenario | Erwartung |
|---|---|---|
| 1 | Frage zu Öffnungszeiten per WhatsApp | Antwort < 30 s, KI-Offenlegung in der ersten Nachricht, Inhalt aus dem Wissen |
| 2 | Probetraining buchen | Höchstens 3 Vorschläge, Rückfrage, Buchung erst nach „Ja“, Termin unter **Termine** |
| 3 | „Ich möchte mit einem Menschen sprechen“ | Status open in der Inbox, Label, Team, private Notiz; KI schweigt danach |
| 4 | Team antwortet in der Inbox, Kundin schreibt weiter | Keine KI-Antwort; „pending“ in der Inbox → KI antwortet wieder |
| 5 | „Stopp“ / „Bitte keine Nachrichten mehr“ | Einmalige Bestätigung, Abmeldung gespeichert, kein „Kunden zurückholen“ mehr |
| 6 | Gesundheitsfrage | Keine Empfehlung, Angebot der Übergabe; Text nicht an das Modell |
| 7 | Gleiches Gespräch über Instagram und Website-Chat | Richtiger Kanal, Antworten im selben Kanal |
| 8 | Kampagne mit 1 Empfänger (eigene Nummer, Einwilligung) | Vorlage kommt an; zweite Kampagne im Quartal sendet nicht (T1) |
| 9 | Budgetwarnung (Testwert) | Warnung bei 80 %/100 % sichtbar; Kundenantworten laufen weiter |
| 10 | Datenexport und Anonymisierung eines Testkontakts | JSON-Export vollständig, Anonymisierung entfernt Namen/Nummer |

Automatisiert abgedeckt (CI, jede Änderung): Webhook-Fluss inkl. Übergabe/Team/Abschluss (`e2e/pilot.spec.ts`,
`tests/db/chatwoot.test.ts`), Kampagnenregeln (`tests/db/campaigns.test.ts`), MCP (`e2e/channels.spec.ts`),
Registrierung (`e2e/auth.spec.ts`), Mandantentrennung/RLS (`tests/db/*`). Gegen echtes Chatwoot: `scripts/chatwoot-smoke.ts`.

## D. Während des Piloten (wöchentlich)

- [ ] Kennzahlen im Dashboard notieren: Anfragen, „von der KI gelöst“, Antwortzeit, Übergaben, Probetrainings, Budget
- [ ] Stichprobe von 10 Gesprächen je Studio lesen (Qualität, falsche Antworten, unnötige Übergaben) → Wissen ergänzen
- [ ] Fehlgeschlagene Zustellungen prüfen: erscheinen auf **Start → Braucht deine Aufmerksamkeit** (sollte leer sein)
- [ ] Audit-Log auf `billing.risk.*`, `budget.threshold_reached` prüfen
- [ ] Feedback-Gespräch mit Inhaber·in (15 Minuten)

## E. Erfolgskriterien für das Pilotende

- ≥ 60 % der Gespräche ohne Übergabe gelöst, Median-Antwortzeit < 1 Minute
- Keine falsche Preis-/Regelauskunft in den Stichproben (sonst Wissen/Systemanweisung nachschärfen)
- Keine Zustellung nach Abmeldung, keine doppelten Buchungen, kein Datenleck zwischen Studios
- Inhaber·in würde weiterzahlen (Abo aktiv nach Testzeitraum)

## F. Notfall

- KI für ein Studio sofort abschalten: **Assistentin → Verhalten → „Assistentin aktiv“ aus** (neue Nachrichten gehen an das Team)
- Kanal pausieren: **Einstellungen → Erweitert → Team-Inbox → „Verbindung pausieren“**
- Werbung stoppen: unter **Kunden zurückholen** pausieren; global: Cron-Container stoppen (`docker compose stop cron`)
- Wiederherstellung Chatwoot-DB: deploy/README.md → „Backup & Wiederherstellung“
