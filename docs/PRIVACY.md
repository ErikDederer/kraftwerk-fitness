# Datenschutz – Tresen AI

> **Status:** Technische und organisatorische Vorbereitung. Dieses Dokument ist **keine Rechtsberatung** und belegt keine „vollständige Rechtskonformität“. Vor einem Echtbetrieb müssen Studio und ggf. Datenschutzbeauftragte·r die markierten Punkte prüfen und bestätigen.
>
> Legende der Zuständigkeit: **[App]** = in dieser Anwendung umgesetzt · **[Anbieter]** = externer Dienst/Vertrag · **[Studio]** = organisatorische Pflicht des Studios

Stand der geprüften Quellen: 13.10.2026 (siehe Abschnitt 13).

---

## 1. Rollen

| Beteiligte | Rolle (DSGVO) | Anmerkung |
|---|---|---|
| Fitnessstudio (Betreiber) | Verantwortlicher (Art. 4 Nr. 7) | entscheidet über Zwecke und Mittel |
| Entwickler/Betreiber der Anwendung (falls extern) | Auftragsverarbeiter (Art. 28) | AVV mit dem Studio erforderlich **[Studio]** |
| Supabase (Datenbank, Auth) | Unterauftragsverarbeiter | DPA + Subprocessor-Liste prüfen **[Anbieter]** |
| Hosting der Next.js-App (Render, Region Frankfurt) | Unterauftragsverarbeiter | DPA **[Anbieter]** – vollständige Liste: `content/legal/subprozessoren.md` (`/subprozessoren`) |
| Anthropic (Claude Haiku, Standard – nur falls aktiviert) | Unterauftragsverarbeiter | DPA, Region, Aufbewahrung (30-Tage-Standard) prüfen **[Anbieter]** |
| OpenAI (Alternative – nur falls aktiviert) | Unterauftragsverarbeiter | DPA, Datenresidenz, Aufbewahrung prüfen **[Anbieter]** |
| Chatwoot CE (selbst betrieben, Hetzner DE) | Teil unserer Verarbeitung | keine Weitergabe an Dritte; Backups verschlüsselt ablegen **[Betrieb]** |
| Meta (WhatsApp Business Platform, künftig) | je nach Konstellation Auftragsverarbeiter für Nachrichteninhalte; eigene Verantwortlichkeit für bestimmte Metadaten möglich | WhatsApp Business-/Cloud-API-Bedingungen prüfen **[Anbieter]** |
| Anmeldeanbieter für Mitgliedschaftsverträge (künftig) | eigener Verantwortlicher oder Auftragsverarbeiter – abhängig vom Vertrag | Vertragsabschluss erfolgt **dort**, nicht in dieser App |

## 2. Datenflüsse

```
Kund·in ──WhatsApp──▶ Meta (künftig) ──Webhook (signiert)──▶ App-Server (EU)
                                                         │
                                                         ├─▶ Supabase Postgres (EU-Region): Kontakte, Nachrichten,
                                                         │    Termine, Einwilligungen, Audit (ohne Inhalte)
                                                         │
                                                         └─▶ (optional) Anthropic- oder OpenAI-API: nur letzte Nachrichten DIESES
                                                              Gesprächs + Systemregeln + Werkzeugergebnisse
                                                              (keine Telefonnummer, kein Name, keine anderen Kontakte;
                                                              mögliche Gesundheitsangaben werden NICHT übertragen)
Team-Browser ◀──HTTPS (httpOnly-Session)──▶ App-Server (Browser spricht nie direkt mit Supabase)
Kund·in ──Link──▶ Anmeldeseite (Demo: Simulation; künftig externer Anmeldeanbieter)
```

Im Prototyp ersetzt ein **Simulator** WhatsApp; es werden keine echten Nachrichten versendet. **[App]**

## 3. Verarbeitete Daten (Datenminimierung)

| Kategorie | Felder | Zweck |
|---|---|---|
| Kontakt | Anzeigename, Telefonnummer, Quelle, Interessent·in/Mitglied, Notizen | Kommunikation, Zuordnung |
| Nachrichten | Text, Zeitpunkt, Absenderrolle | Beantwortung von Anfragen, Übergabe ans Team |
| Gesprächszusammenfassung | Stichpunkte zu älteren Nachrichten eines Gesprächs (ohne Kontaktdaten, ohne Gesundheitsangaben) | Kontext für die Assistenz bei langen Gesprächen; wird mit dem Kontakt bzw. nach der Aufbewahrungsfrist gelöscht |
| Termine / Buchungen | Zeitpunkt, Leistung, Ressource (z. B. Mitarbeiter·in, Tisch), Personenzahl | Terminbuchung |
| Anfragen (Betriebe ohne Kalender) | Name, Telefon oder E-Mail, Anliegen im Freitext, je Branche weitere Angaben (z. B. Ort/PLZ) | Bearbeitung der Anfrage durch das Team |
| Mitgliedschaft | Status (nicht gesendet / gesendet / abgeschlossen / unklar), Zeitstempel | Anmeldeprozess begleiten |
| Einwilligungen/Widersprüche | Art, Status, Quelle, Nachweis-Nachricht | Nachweis (Art. 7 Abs. 1), Beachtung von Widersprüchen |
| Kalender-Abgleich (optional, vom Betrieb verbunden) | Zugangsdaten zum Kalender des Betriebs (verschlüsselt); im Kalender des Betriebs: Zeitpunkt, Leistung, Name der Kund·in | Belegte Zeiten nicht anbieten, Buchungen im eigenen Kalender sehen |
| Audit | Aktion, Objekt-ID, Zeitpunkt – **ohne Inhalte, ohne Telefonnummern** | Nachvollziehbarkeit, Sicherheit |
| Nutzungszähler | Anzahl Nachrichten/Modellaufrufe | Kostenschätzung |

Nicht erhoben: Geburtsdatum, Adresse, Zahlungsdaten, Gesundheitsdaten. **[App]**

**Gesundheitsdaten (Art. 9 DSGVO):** Kund·innen können sie trotzdem im Freitext schreiben. Die App erkennt typische Begriffe deterministisch, markiert die Nachricht, gibt **keine** Empfehlung, sendet den Text **nicht** an ein Sprachmodell – auch später nicht als Teil des Verlaufs oder der Zusammenfassung – und bietet die Übergabe an das Team an. Notizfelder weisen darauf hin, keine Gesundheitsdaten einzutragen. **[App]** Das Studio muss festlegen, wie das Team mit solchen Angaben umgeht (Löschung/Weiterleitung). **[Studio]**

## 4. Zwecke und **zu bestätigende** Rechtsgrundlagen

| Zweck | mögliche Rechtsgrundlage (vom Studio zu bestätigen) |
|---|---|
| Beantwortung eigener Anfragen der Kund·innen, Terminbuchung | Art. 6 Abs. 1 lit. b (vorvertraglich/vertraglich) |
| Einsatz einer KI-Assistenz zur Beantwortung | Art. 6 Abs. 1 lit. b bzw. lit. f – Interessenabwägung dokumentieren |
| Eine Erinnerung nach Versand des Anmeldelinks | **ausdrückliche Einwilligung im Chat** (Art. 6 Abs. 1 lit. a; § 7 Abs. 2 Nr. 2 UWG) – die App fragt aktiv und speichert den Nachweis |
| Werbliche Nachrichten / Massenversand | in Version 1 **technisch deaktiviert** (Check-Constraint) |
| Audit, Sicherheit | Art. 6 Abs. 1 lit. f, Art. 32 |

**§ 7 UWG:** Werbung per elektronischer Nachricht (WhatsApp gilt als elektronische Post) ohne vorherige ausdrückliche Einwilligung ist eine unzumutbare Belästigung (§ 7 Abs. 2 Nr. 2 UWG). Die Bestandskundenausnahme (§ 7 Abs. 3) ist an vier Bedingungen geknüpft (Erhebung im Zusammenhang mit einem Verkauf, ähnliche eigene Waren, kein Widerspruch, Hinweis auf Widerspruchsrecht bei Erhebung **und** jeder Verwendung). Die App wendet diese Ausnahme **nicht automatisch** an; eine Telefonnummer in der Datenbank (auch aus „Bestandskundenimport“) gilt **nicht** als Einwilligung. **[App]** Ob die einmalige Erinnerung im Einzelfall als Werbung einzustufen ist, bewertet das Studio; die App setzt vorsorglich eine ausdrückliche Einwilligung voraus. **[Studio]**

## 5. Transparenz und KI-Hinweis

- **EU AI Act, Art. 50 Abs. 1:** Anbieter von KI-Systemen, die direkt mit natürlichen Personen interagieren, müssen dafür sorgen, dass die Personen informiert werden, dass sie mit einem KI-System interagieren (sofern nicht offensichtlich). Art. 50 gilt seit **2. August 2026**; nach den ausgewerteten Quellen wurde Art. 50 Abs. 1 durch das „Digital Omnibus“-Paket nicht verschoben (bitte Status im Amtsblatt prüfen). **[App]** Die erste Antwort jedes Gesprächs beginnt deterministisch mit „Hallo, ich bin <Name der Assistenz>, die digitale Assistenz (KI) von <Studio> …“; die Erinnerung nennt ebenfalls „(KI)“.
- **Datenschutzhinweise (Art. 13/14 DSGVO):** Das Studio muss Hinweise bereitstellen (z. B. Link im WhatsApp-Profil/auf der Website und in der ersten Nachricht): Verantwortlicher, Zwecke, Rechtsgrundlagen, Empfänger (Supabase, Hosting, ggf. Anthropic/OpenAI, Meta), Drittlandübermittlungen, Speicherdauer, Betroffenenrechte, Widerspruchsrecht, KI-Einsatz. **[Studio]**
- **DDG/TDDDG:** Die Team-Oberfläche setzt nur technisch notwendige Session-Cookies (Anmeldung). Nach § 25 Abs. 2 Nr. 2 TDDDG ist dafür keine Einwilligung erforderlich. Keine Tracker, keine Werbeanalyse, Schriften werden selbst ausgeliefert. **[App]** Eine öffentliche Website/Anmeldeseite braucht ein Impressum nach § 5 DDG. **[Studio]**

## 6. Einwilligungen, Widersprüche, Abmeldungen **[App]**

- Abmeldung („Bitte keine weiteren Nachrichten“, „Stopp“ …) wird **serverseitig deterministisch** erkannt – nicht vom Modell. Folge: `followup` und `marketing` = widerrufen, geplante Erinnerungen storniert, Ereignis im Audit, **einmalige** Bestätigung.
- Eigene neue Anfragen der Person werden weiterhin beantwortet.
- Das Team kann Widersprüche erfassen (z. B. telefonisch), aber **keine** Einwilligung im Namen der Person setzen.
- Ein früherer Widerspruch wird durch ein späteres „Ja“ im Chat nicht automatisch überschrieben.
- Höchstens **eine** Erinnerung je Kontakt (Unique-Constraint); vor dem Versand prüft die Datenbank Einwilligung, Widerspruch, Mitgliedschaftsstatus, Gesprächsstatus und vorherigen Versand. Bei **unbekanntem** Status wird nichts gesendet; das Team prüft.

## 7. Betroffenenrechte **[App] + [Studio]**

| Recht | Umsetzung |
|---|---|
| Auskunft / Datenübertragbarkeit (Art. 15, 20) | „Datenschutz“ → Export (JSON, inkl. Buchungen und Anfragen) – nur Inhaber·in/Admin, protokolliert |
| Löschung (Art. 17) | „Datenschutz“ → Anonymisieren: Name, Telefon, Notizen, alle Nachrichteninhalte und die Angaben in Anfragen entfernt, künftige Termine abgesagt, Erinnerungen storniert, Anmeldelink entwertet; anonyme Zähler bleiben |
| Widerspruch (Art. 21) | Chat-Abmeldung oder Erfassung durch das Team |
| Berichtigung (Art. 16) | Anzeigename/Notizen in der Kundenkarte |

Fristen (in der Regel ein Monat, Art. 12 Abs. 3) und Identitätsprüfung organisiert das Studio. **[Studio]**

### Ergänzungen (November 2026)

| Daten | Zweck | Wo | Löschung |
|---|---|---|---|
| Sprache des Gesprächs (`conversations.language`) | Antwort in der Sprache der Kundin | App | mit dem Gespräch/Kontakt |
| Warteliste (`waitlist_entries`: Leistung, Zeitraum, Personenzahl) | Angebot bei frei werdendem Platz – nur nach Zustimmung im Chat | App | 90 Tage nach Abschluss automatisch, mit dem Kontakt sofort. In der Datenauskunft je Kontakt enthalten; beim Anonymisieren enden offene Einträge |
| Erlaubnis „Bewertungsbitte“ (`communication_permissions`, Art `review`) mit Beleg-Nachricht | Nachweis der Einwilligung | App | mit dem Kontakt |
| Leads aus Lead-Anzeigen (`meta_lead_events`: Lead-Kennung, Einwilligung ja/nein) | Idempotenz und Nachweis der Einwilligung aus dem Formular | App | mit dem Betrieb; der Kontakt selbst wie üblich |
| Stand der Erinnerung/Bewertungsbitte je Buchung | höchstens eine Nachricht je Buchung | App | mit der Buchung |
| Zweiter Faktor (TOTP) | Zwei-Faktor-Anmeldung des Teams | Supabase Auth | beim Ausschalten bzw. mit dem Konto |
| Wochenbericht | nur Zahlen, keine Namen oder Inhalte | E-Mail an Inhaber·in | – |
| Löschauftrag (`business_deletions`: Betrieb, Name, wer, wann, Anzahl gelöschter Anmeldungen) | Nachweis der Löschung des Betriebs | App | bleibt als Nachweis ohne Inhalte; alle Daten des Betriebs werden gelöscht |
| Bestätigte Links beim Ändern der E-Mail (`private.email_change_confirmations`) | doppelte Bestätigung | App | mit Abschluss der Änderung |

**Export und Löschung des Betriebs (Einstellungen → Daten & Konto, nur Inhaber·in):** Der Export ist ein ZIP mit
Kontakten, Gesprächen und Nachrichten, Buchungen, Anfragen, Einwilligungen, Warteliste und Anzahlungen (je CSV und
JSON), protokolliert. Die Löschung hat 30 Tage Frist und lässt sich bis dahin zurücknehmen; das Abo endet zum Ende des
bezahlten Zeitraums. Nach der Frist löscht der Planer den Betrieb mit allen Daten (Fremdschlüssel mit Kaskade), beendet
das Abo bei Stripe sofort und löscht Anmeldungen, zu denen kein Betrieb mehr gehört. Inhaber·innen bekommen bei
Auftrag und Ausführung eine E-Mail (sofern SMTP eingerichtet ist). In der öffentlichen Demo ist beides gesperrt.
In Sicherungen bleiben die Daten bis zu deren Ablauf (Abschnitt 11).

Logs und Fehlerberichte enthalten keine Namen, Nummern, Adressen oder Nachrichtentexte (docs/SECURITY.md, Abschnitt 5).
Sicherungen der App-Datenbank enthalten personenbezogene Daten und sind verschlüsselt außerhalb des Servers abzulegen.

## 8. Speicherdauer

Es gibt **keine allgemeingültige Pflichtfrist**; die App erfindet keine. Das Studio legt unter „Datenschutz“ eine Frist für Inhalte abgeschlossener Gespräche fest; ohne Festlegung wird nichts automatisch gelöscht. Dieselbe Frist gilt für die Angaben in erledigten Anfragen; offene Anfragen bleiben unberührt. Testanfragen aus dem Testchat werden nach 24 Stunden entfernt. Für Vertrags- und Buchhaltungsunterlagen (z. B. § 147 AO, § 257 HGB) ist der Anmeldeanbieter bzw. das Studio zuständig – diese Daten liegen nicht in dieser App. **[Studio]**

Offen: Fristen für Audit-Ereignisse, Nutzungszähler und abgesagte Termine festlegen. **[Studio]**

## 9. Hosting, Regionen, Drittlandübermittlung **[Anbieter] + [Studio]**

- **Supabase:** Projekt in einer konkreten EU-Region (z. B. Frankfurt `eu-central-1`) anlegen. Laut Supabase bleiben Datenbank, Auth und Storage in der gewählten Region; Backups, Logs und Unterauftragsverarbeiter können die Bewertung aber beeinflussen → DPA (supabase.com/legal/dpa) und Subprocessor-Liste prüfen. Supabase ist ein US-Unternehmen → Übermittlungsgrundlage (EU-US Data Privacy Framework-Zertifizierung oder SCC) dokumentieren.
- **App-Hosting:** EU-Region für Server-Funktionen wählen, DPA abschließen.
- **OpenAI (optional):** Ein EU-Serverstandort der App garantiert **nicht**, dass die Modellverarbeitung in der EU stattfindet. OpenAI bietet für berechtigte API-Kunden eine Europa-Datenresidenz (neues Projekt mit Region Europa, In-Region-Verarbeitung mit Zero Data Retention). Vor Aktivierung prüfen: DPA unterzeichnet, Projekt mit EU-Residenz, Aufbewahrung/Zero Data Retention, Nutzung zu Trainingszwecken ausgeschlossen, Subprocessor-Liste. Erst danach `OPENAI_PROCESSING_TERMS_CONFIRMED=true` setzen – die App startet sonst nicht mit OpenAI. **Keine echten Kundendaten** an das Modell, bevor diese Prüfung abgeschlossen ist.
- **Meta/WhatsApp:** Business-Konto, Cloud-API-Bedingungen, Datenverarbeitungsbedingungen und Speicherort prüfen.

## 10. Benötigte Verträge (AVV/DPA)

- [ ] AVV Studio ↔ Betreiber der Anwendung (falls nicht das Studio selbst)
- [ ] Supabase DPA
- [ ] Hosting-DPA
- [ ] OpenAI DPA (nur bei Aktivierung)
- [ ] Meta WhatsApp Business-Bedingungen inkl. Datenverarbeitung
- [ ] Vertrag mit dem Anmeldeanbieter (Rollenklärung)
- [ ] Verzeichnis von Verarbeitungstätigkeiten (Art. 30) ergänzen
- [ ] Datenschutz-Folgenabschätzung (Art. 35) prüfen – KI-Einsatz mit Kundenkommunikation; Ergebnis dokumentieren

## 11. Sicherung, Wiederherstellung, Löschung in Backups

- Supabase führt tägliche Backups (planabhängig, ggf. Point-in-Time-Recovery). **[Anbieter]**
- Wiederherstellung: in ein **separates** Projekt wiederherstellen, prüfen, dann gezielt Daten übernehmen. Vor jedem Restore: Liste der seit dem Backup anonymisierten Kontakte aus dem Audit (`contact.anonymized`) exportieren und nach dem Restore **erneut anonymisieren**, damit gelöschte Daten nicht wieder aufleben. **[Studio]**
- Löschung in Backups: Backups werden nicht einzeln bearbeitet; sie laufen gemäß Aufbewahrung des Anbieters aus. In den Datenschutzhinweisen die maximale Backup-Aufbewahrung nennen. **[Studio]**
- Restore-Test mindestens einmal vor Go-live durchführen und protokollieren. **[Studio]**

## 12. Datenschutzvorfälle (Art. 33/34)

1. Erkennen und eindämmen (Schlüssel rotieren, betroffene Sitzungen beenden, Zugriff sperren).
2. Bewerten: Welche Daten, wie viele Personen, Risiko? Audit-Log und Supabase-Logs sichern.
3. Meldung an die zuständige Aufsichtsbehörde **innerhalb von 72 Stunden**, sofern ein Risiko nicht unwahrscheinlich ist; bei hohem Risiko Benachrichtigung der Betroffenen.
4. Dokumentation jedes Vorfalls (auch nicht meldepflichtiger), Ursachenanalyse, Maßnahmen.

Ansprechpartner und Meldeweg legt das Studio fest. **[Studio]**

## 13. Geprüfte Quellen (13.10.2026)

- § 7 UWG – gesetze-im-internet.de/uwg_2004/__7.html
- § 25 TDDDG – gesetze-im-internet.de/ttdsg/__25.html
- Verordnung (EU) 2024/1689 (AI Act), Art. 50; Berichte zum Digital-Omnibus (u. a. Gibson Dunn, Jones Walker) – Status im Amtsblatt prüfen
- Supabase: „GDPR compliance“ (supabase.com/docs/guides/security/gdpr-compliance)
- OpenAI: „Introducing data residency in Europe“ (openai.com/index/introducing-data-residency-in-europe)

## 14. Vor dem Echtbetrieb vom Studio zu bestätigen

1. Rechtsgrundlagen je Zweck (Abschnitt 4), Interessenabwägung für die KI-Assistenz.
2. Ob die einmalige Erinnerung eingesetzt wird und mit welchem Einwilligungstext.
3. Datenschutzhinweise inkl. KI-Hinweis, Impressum.
4. Verträge aus Abschnitt 10, Regionen aus Abschnitt 9.
5. Modellwahl (`gpt-4o-mini` oder `gpt-4.1-mini`) und OpenAI-Verarbeitungsbedingungen – oder Verzicht auf ein externes Modell.
6. Aufbewahrungsfristen (Abschnitt 8).
7. Umgang mit Gesundheitsangaben im Freitext.
8. Rollen und Berechtigungen der Mitarbeitenden (owner/admin/staff).
9. Zuständigkeiten für Betroffenenanfragen und Vorfälle.
10. Welche Bestandsdaten (Import) überhaupt übernommen werden dürfen – ohne Einwilligung keine initiativen Nachrichten.
