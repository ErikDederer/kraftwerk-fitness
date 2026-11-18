# HANDOFF – was ein Mensch tun muss

Alles hier kann der Code nicht selbst erledigen (Zugänge, Verträge, Käufe, Rechtliches).
Die App läuft ohne diese Punkte im Demo-Modus mit Mocks weiter; fehlende Konfiguration
führt in Production zu einer klaren Fehlerseite bzw. einem deaktivierten Bereich – nie zu einem stillen Fallback.

Format je Eintrag: **Was** · **Wo** · **Env-Variablen danach** · **Abhängige Aufgabe**

> Stand: Produktplan 9–16 und „Branchen & Performance“ (31–39) umgesetzt. Die geordnete Go-Live-Reihenfolge steht am Ende.

## Zugänge & Accounts

### H1 Hetzner-Server (DE)
- **Was:** Cloud-Server (z. B. CPX31, 4 vCPU/8 GB, Standort Nürnberg/Falkenstein) anlegen, SSH-Key hinterlegen, Firewall: 22, 80, 443. Docker + Compose-Plugin installieren.
- **Wo:** console.hetzner.cloud
- **Env:** keine im Repo; Server-`.env` nach `deploy/.env.example`
- **Abhängig:** 10 (Betrieb), 16

### H2 Domain & DNS (tresen.ai)
- **Was:** Domain registrieren; A/AAAA-Records `app.tresen.ai` und `inbox.tresen.ai` auf die Server-IP.
- **Wo:** Registrar der Wahl
- **Env:** `APP_DOMAIN`, `CHATWOOT_DOMAIN`, `APP_BASE_URL=https://app.tresen.ai`, `CHATWOOT_FRONTEND_URL=https://inbox.tresen.ai`
- **Abhängig:** 10, 11, 14

### H3 Supabase Pro (EU)
- **Was:** Projekt in Region Frankfurt (eu-central-1) anlegen, Pro-Plan, Migrationen mit `supabase db push` einspielen, Auth-E-Mail-Versand (SMTP) konfigurieren, Site-URL `https://app.tresen.ai`.
- **Wo:** supabase.com/dashboard
- **Env:** `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`
- **Auth für Self-Service:** Authentication → Sign-ups erlauben, **E-Mail-Bestätigung an**, Redirect-URL `https://app.tresen.ai/onboarding` erlauben, eigenes SMTP; optional CAPTCHA (hCaptcha/Turnstile) gegen Bot-Registrierungen.
- **Abhängig:** alle (Echtbetrieb)

### H4 Meta Business / WhatsApp Cloud API / Instagram / Messenger
- **Was:** Meta-Business-Verifizierung, Meta-App (Typ Business) mit WhatsApp, Instagram, Messenger; Tech-Provider-Status für Embedded Signup beantragen; Konfigurations-ID für Embedded Signup anlegen.
- **Wo:** business.facebook.com, developers.facebook.com
- **Env:** in Chatwoot (Super-Admin → Einstellungen): `WHATSAPP_APP_ID`, `WHATSAPP_CONFIGURATION_ID`, `WHATSAPP_APP_SECRET`, `FB_APP_ID`, `FB_APP_SECRET`, `FB_VERIFY_TOKEN`, `IG_VERIFY_TOKEN`; in der App: `META_APP_ID`, `META_EMBEDDED_SIGNUP_CONFIG_ID`
- **Embedded Signup:** Läuft in Chatwoot CE („Kanal hinzufügen → WhatsApp“), sobald `WHATSAPP_APP_ID`/`WHATSAPP_CONFIGURATION_ID` in Chatwoot gesetzt sind. In der App `META_APP_ID` und `META_EMBEDDED_SIGNUP_CONFIG_ID` setzen, damit der Assistent den Weg anzeigt.
- **Abhängig:** 11 (echte Kanäle), 13 (Vorlagen freigeben lassen), 14 (Embedded Signup)

### H5 Anthropic (Claude Haiku)
- **Was:** Organisation anlegen, Zahlungsmittel, API-Key erzeugen, Datenverarbeitungsbedingungen (DPA) prüfen/akzeptieren.
- **Wo:** console.anthropic.com
- **Env:** `ASSISTANT_PROVIDER=anthropic`, `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL=claude-haiku-5-5` (Standard), `ANTHROPIC_PROCESSING_TERMS_CONFIRMED=true` – erst nach geprüfter DPA setzen; ohne diese Werte bleibt der deterministische Mock aktiv
- **Preise (Kosten je Aufruf, Budget):** aus der Preisliste von Anthropic für das gewählte Modell in EUR umrechnen und setzen: `ANTHROPIC_PRICE_INPUT_EUR_PER_MTOK`, `ANTHROPIC_PRICE_OUTPUT_EUR_PER_MTOK`, `ANTHROPIC_PRICE_CACHE_READ_EUR_PER_MTOK`, `ANTHROPIC_PRICE_CACHE_WRITE_EUR_PER_MTOK` (je 1 Mio. Tokens). Ohne sie gilt die Pauschale `COST_MODEL_EUR_PER_1K_TOKENS`.
- **Prompt-Caching** ist eingebaut (Systemregeln + Werkzeuge). Ob es greift, zeigt die Spalte `usage_events.cached_units` nach einigen Gesprächen; bleibt sie 0, ist der feste Teil kürzer als das Minimum des Modells – dann kein Handlungsbedarf, nur kein Rabatt.
- **Zweiter Anbieter (optional):** Sind zusätzlich `OPENAI_API_KEY`, `OPENAI_MODEL` (erlaubt: gpt-4o-mini, gpt-4.1-mini) und `OPENAI_PROCESSING_TERMS_CONFIRMED=true` gesetzt, kann jeder Betrieb unter Einstellungen → Erweitert → Sprachmodell wählen; Preise analog `OPENAI_PRICE_*`. Entscheidung: zweiten Anbieter anbieten oder nicht.
- **Danach testen:** Testchat im Demo-Studio mit `APP_MODE=connected` (Staging), Kosten in „Start → Mehr Details“ prüfen
- **Abhängig:** 12 (echtes Modell statt Mock), 42 (Kosten je Aufruf, Modellwahl)

### H6 Magicline-API
- **Was:** Partner-/API-Zugang bei Magicline beantragen (je Studio Freigabe durch das Studio), Base-URL und API-Key erhalten, Testmandant.
- **Wo:** Magicline Partner-Programm / Open API
- **Env:** `MAGICLINE_API_BASE_URL`, `MAGICLINE_API_KEY` (später pro Studio verschlüsselt)
- **Code:** `src/server/crm/magicline.ts` ist ein Stub (Demo: fiktive Daten, Connected: klare Fehlermeldung). Mit API-Doku die Methoden `findContacts`, `getContact`, `listVisits` und `scheduling` gegen die echte API implementieren; Tests in `tests/db/mcp.test.ts` erweitern
- **Abhängig:** 12 (Adapter ersetzt Stub)

### H7 Stripe
- **Was:** Stripe-Konto (DE). Zum Entwickeln eine eigene **Sandbox** (nicht den geteilten Testmodus) anlegen. Je Tarif ein **eigenes Produkt** (Start, Pro) mit Monatspreis (249 € / 449 €). Coupon „Kette −20 %“ (prozentual, dauerhaft). Kundenportal aktivieren (Kündigen, Zahlungsart, Rechnungen). Webhook-Endpunkt `https://app.tresen.ai/api/stripe/webhook` mit genau diesen Ereignissen: `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`, `invoice.payment_failed`, `charge.dispute.created`, `charge.refunded`, `radar.early_fraud_warning.created`.
- **Schlüssel:** Eingeschränkten Schlüssel (`rk_…`) statt Secret Key verwenden (Rechte: Checkout Sessions, Customers, Subscriptions, Billing Portal, Invoice Items schreiben; Charges lesen).
- **Preise eintragen:** `update plans set stripe_price_id = 'price_…' where code = 'start';` (bzw. `pro`).
- **Steuern:** Stripe Tax erst aktivieren (`STRIPE_AUTOMATIC_TAX=true`), wenn eine Steuerregistrierung (DE, ggf. OSS) in Stripe hinterlegt ist – sonst wird keine Steuer berechnet. Mit Steuerberatung klären.
- **Abrechnung nach Verbrauch (Budget überschritten, Regel „nach Verbrauch“):** umgesetzt (Aufgabe 43). In der ersten Monatswoche legt der Scheduler für jeden betroffenen Betrieb **eine** Rechnungsposition „Mehrverbrauch <Monat>“ am Stripe-Kunden an; Stripe nimmt sie in die nächste Abo-Rechnung auf. Höchstens eine Position je Betrieb und Monat (Tabelle `overage_charges`). Dafür braucht der eingeschränkte Schlüssel zusätzlich das Recht **Invoice Items: schreiben** (und lesen).
  - **Entscheidung:** Für eine einzelne Monatsposition genügt das. Sollen Verbrauchspreise feiner werden (je Nachricht, Guthaben, Staffeln), empfiehlt Stripe Metronome neben dem bestehenden Abo („Metronome with Stripe Subscriptions“).
  - **Steuer:** Mit der Steuerberatung klären, ob für die Position „Mehrverbrauch“ derselbe Steuercode wie für das Abo gilt, bevor `STRIPE_AUTOMATIC_TAX=true` gesetzt wird.
- **Anzahlungen für Buchungen (Aufgabe 63, umgesetzt):** Stripe Connect, Betrieb als Händler (Accounts v2: volles Dashboard, Gebühren und Verluste bei Stripe, Direktzahlungen). Tresen nimmt keine Gebühr und hält nie fremdes Geld.
  - **Einmalig auf der Plattform (1–2 h + Prüfung durch Stripe):** Connect im Stripe-Konto aktivieren und das Plattformprofil ausfüllen (Branche „Software“, Art „SaaS mit Zahlungen“). Webhook-Endpunkt für **Ereignisse auf verbundenen Konten** anlegen: `https://app.tresen.ai/api/stripe/connect-webhook` mit `checkout.session.completed` und `checkout.session.async_payment_succeeded`; dessen Geheimnis → `STRIPE_CONNECT_WEBHOOK_SECRET`. Der eingeschränkte Schlüssel braucht zusätzlich Schreibrechte für Connect-Konten (v2 Accounts, Account Links) und Checkout Sessions auf verbundenen Konten.
  - **Je Betrieb (10 Minuten):** Einstellungen → Verbindungen → „Anzahlungen (dein Stripe-Konto)“ → „Verbinden“ → Einrichtung bei Stripe. Danach je Leistung den Betrag und die Zeit zum Bezahlen (30 Minuten bis 1 Tag, Standard 2 Stunden) festlegen.
  - **Ablauf:** Die Assistentin reserviert den Termin und schickt den Zahlungslink als eigene Nachricht. Geht die Anzahlung nicht rechtzeitig ein, gibt der Server den Termin frei und sagt der Kundin Bescheid. Kommt die Zahlung erst danach, wird das Gespräch an das Team übergeben (Erstattung oder neuer Termin – im eigenen Stripe-Dashboard). Testbuchungen verlangen nie eine Anzahlung.
  - **Entscheidung offen:** Erstattung bei Absage durch die Kundin regelt der Betrieb selbst (Stornobedingungen im Wissen, Erstattung im Stripe-Dashboard). Eine automatische Erstattung bis X Stunden vorher wäre eine Erweiterung.
  - **Nicht durch Doku belegt:** Stripe-Version der v2-Aufrufe – die Doku nennt in Leitfaden und Referenz unterschiedliche Versionsnamen; wir nutzen die Standardversion des Stripe-SDK 23. Vor dem Start in der Sandbox einmal vollständig durchspielen.
- **Env:** `STRIPE_SECRET_KEY` (rk_…), `STRIPE_WEBHOOK_SECRET` (whsec_…), `STRIPE_CHAIN_COUPON_ID`, optional `STRIPE_AUTOMATIC_TAX=true`
- **Abhängig:** 14
- **Go-Live:** Stripe Go-Live-Checkliste durchgehen (https://docs.stripe.com/get-started/checklist/go-live)

### H8 Chatwoot-Instanz (nach H1/H2)
- **Was:** Super-Admin anlegen, Platform-App erzeugen (Token für die Kontoanlage), Installationsname/Logo setzen, Registrierung deaktivieren.
- **Wo:** `https://inbox.tresen.ai/super_admin`
- **Platform-App:** Super-Admin → Platform Apps → „Tresen“ anlegen; Token als `CHATWOOT_PLATFORM_TOKEN`. Die automatische Einrichtung (Account, Inhaber·in als Admin, Agent Bot) ist lokal gegen Chatwoot 4.19.1 geprüft. Agent Bots aus der Platform-API haben kein Webhook-Secret → Zuordnung über das 256-Bit-URL-Token.
- **Env:** `CHATWOOT_PLATFORM_TOKEN` (für die automatische Kontoanlage, Aufgabe 14), `APP_ENCRYPTION_KEY` (32 Byte, base64, `openssl rand -base64 32`, sicher aufbewahren); `CHATWOOT_BASE_URL`/`CHATWOOT_PUBLIC_URL` setzt docker-compose
- **Pro Studio (automatisch seit Aufgabe 20):** Beim Anlegen eines Studios legt die App Account, Inhaber·in (Admin), Agent Bot, einen Einrichtungs-Nutzer „Tresen Einrichtung“ (`einrichtung-a<ID>-…@tresen.invalid`, Admin; sein Token verschlüsselt in `chatwoot_links.api_token_ciphertext`) und das Team „Empfang“ an. Damit richtet die App den Website-Chat mit einem Klick ein und weist jeder neuen Inbox automatisch die Assistenz zu. Geprüft lokal gegen Chatwoot 4.19.1 (Platform-Token darf selbst keine Inboxen/Teams anlegen → 401; der Einrichtungs-Nutzer schon → 200). Manuelle Einrichtung (deploy/README.md) nur noch für Altfälle unter Einstellungen → Erweitert.
- **Kanal-Knöpfe WhatsApp/Instagram/Messenger** öffnen in der Team-Inbox die Seite „Kanal hinzufügen“ (`/settings/inboxes/new/whatsapp|instagram|facebook`). Sie erscheinen erst, wenn `META_APP_ID` (Instagram/Messenger) bzw. zusätzlich `META_EMBEDDED_SIGNUP_CONFIG_ID` (WhatsApp) in der App gesetzt sind – sonst sieht die Inhaberin einen Satz „schalten wir gerade frei“. Dieselben Meta-Werte müssen in Chatwoot gesetzt sein (H4).
- **Nicht setzen:** `SAFE_FETCH_ALLOW_PRIVATE_NETWORK` (nur lokal)
- **Abhängig:** 11, 14

### H9 Offsite-Backup
- **Was:** Hetzner Storage Box (oder S3-kompatibler Speicher in der EU) buchen; nächtliche Kopie von `deploy/backups/` per `restic`/`rsync` (Cronjob auf dem Host) einrichten; Wiederherstellung einmal testen.
- **Wo:** console.hetzner.cloud → Storage Box
- **Env:** keine in der App; Zugangsdaten nur auf dem Server (`/root/.restic-env`, `chmod 600`)
- **Abhängig:** 10 (Betrieb), 16 (Go-Live)

### H10 AGB, Datenschutzerklärung, Impressum, AVV
- Registrierung verlangt die Bestätigung „Ich handle als Unternehmer (§ 14 BGB)“ und die Zustimmung zu AGB/Datenschutzhinweisen (Links öffnen in neuem Tab).
- **Entwürfe liegen in `content/legal/*.md`** (Impressum, Datenschutz, AGB, AVV, Unterauftragsverarbeiter, TOMs), Seiten `/impressum`, `/datenschutzerklaerung`, `/agb`, `/avv`, `/subprozessoren`, `/toms` lesen sie zur Laufzeit. Alle tragen „ENTWURF – rechtlich prüfen“ und Platzhalter wie `[FIRMA]`, `[ADRESSE]`, `[DATUM]`; solange der Vermerk drinsteht, sind die Seiten `noindex`.
- **Was:** Kanzlei prüft und ergänzt die Texte (R1/R3), Platzhalter ersetzen, Vermerk entfernen. `[KONTAKT_EMAIL]` füllt die App aus `LEGAL_CONTACT_EMAIL`. Beim E-Mail-Dienst Anbieter, Land und Übermittlungsgrundlage in `subprozessoren.md` eintragen.

### H11 Kalender: Google und Microsoft 365 (Aufgabe 44)
Umgesetzt und mit Vertragstests abgesichert; es fehlen nur die OAuth-Clients der Plattform. Ohne sie zeigt die App „schalten wir gerade frei“ – das Kalender-Abo (iCal) funktioniert sofort und ohne Schlüssel.

**Google**
- **Was:** In der Google Cloud Console ein Projekt anlegen, „Google Calendar API“ aktivieren, OAuth-Zustimmungsbildschirm (extern) mit App-Name, Logo, Datenschutz- und AGB-Link ausfüllen, OAuth-Client vom Typ „Webanwendung“ anlegen.
- **Weiterleitungs-URI:** `https://app.tresen.ai/api/connect/google_calendar/callback`
- **Scopes:** `https://www.googleapis.com/auth/calendar.freebusy` und `https://www.googleapis.com/auth/calendar.events.owned` (bewusst kein Vollzugriff auf Kalender).
- **Prüfung durch Google:** Für öffentliche Apps mit Kalender-Scopes verlangt Google eine Verifizierung (Domain-Nachweis, Datenschutzerklärung, ggf. Demo-Video). Bis dahin nur mit eingetragenen Testnutzern nutzbar – **früh beantragen**, das kann Wochen dauern.
- **Env:** `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`

**Microsoft**
- **Was:** Im Microsoft Entra Admin Center eine App registrieren (Kontotypen: beliebige Organisationen und persönliche Konten), Plattform „Web“, geheimen Clientschlüssel erzeugen (Ablaufdatum notieren!), delegierte Berechtigungen `Calendars.ReadWrite` und `offline_access`.
- **Weiterleitungs-URI:** `https://app.tresen.ai/api/connect/microsoft_calendar/callback`
- **Herausgeber-Verifizierung** (Microsoft Partner-ID) einrichten, sonst sehen Betriebe den Hinweis „nicht verifiziert“.
- **Env:** `MICROSOFT_OAUTH_CLIENT_ID`, `MICROSOFT_OAUTH_CLIENT_SECRET`, optional `MICROSOFT_OAUTH_TENANT` (leer = alle Kontotypen)

**Beide**
- **Danach testen (Staging):** Einstellungen → Verbindungen → „Verbinden“ → zustimmen → Status „Verbunden“. Einen Termin im Kalender eintragen → die Assistentin bietet die Zeit nicht mehr an. Im Testchat mit einem echten (nicht Test-)Kontakt buchen → Termin erscheint innerhalb weniger Minuten im Kalender; absagen → er verschwindet.
- **Nicht aus der Doku bestätigt, daher im Staging prüfen:** Microsoft antwortet beim Löschen eines bereits gelöschten Termins mit 404 (so behandelt); Google akzeptiert `primary` als Kalender-ID in `freeBusy` (so verwendet).
- **Bewusst so:** Ist der Kalender-Anbieter gestört, bucht die Assistentin weiter nach dem Tresen-Kalender und die Karte „Verbindungen“ zeigt den Fehler – Erreichbarkeit geht vor. **Entscheidung:** Soll stattdessen bei gestörtem Abgleich nicht gebucht werden?
- **Datenschutz:** Termine im Kalender enthalten Leistung und Namen der Kundin. Der Kalender gehört dem Betrieb (eigener Vertrag mit Google/Microsoft); in der AVV-Anlage als optionale Anbindung nennen.

## Rechtliches

### R1 AVV/DPA
- Mit jedem Studio (wir = Auftragsverarbeiter): AVV-Vorlage juristisch erstellen lassen.
- Mit Unterauftragsverarbeitern: Hetzner, Supabase, Anthropic, (OpenAI), Meta, Stripe, Magicline – Liste in docs/PRIVACY.md pflegen.

### R2 Markenanmeldung „Tresen AI“
- Recherche und Anmeldung (DPMA/EUIPO, Klassen 9, 35, 42). Chatwoot-Marke wird nicht genutzt.

### R3 Datenschutztexte prüfen
- docs/PRIVACY.md, Hinweise im Chat (KI-Offenlegung, Abmeldung), Einwilligungstexte für Import/Reaktivierung, Impressum/Datenschutzerklärung der Landingpage.

### R4 WhatsApp-Marketing-Regeln
- Einwilligungsnachweise der Studios für importierte Kontakte (Import verlangt eine Bestätigung, speichert Datei + Zeile als Nachweis); Vorlagen-Kategorie „Marketing“ korrekt wählen; Texte der Abmeldehinweise juristisch prüfen.
- Rechtsgrundlage für Reaktivierung (UWG § 7, DSGVO Art. 6 Abs. 1 a) mit Anwalt bestätigen; Quartalsgrenze (1 Nachricht/Person/Quartal) ist technisch erzwungen.

## Offene technische Punkte

### T0 Repository nicht im iCloud-synchronisierten „Dokumente“-Ordner
- In `~/Documents/easyfitness` entstehen wiederholt Konfliktkopien (`datei 2.ts`, auch in `.next/`), die Typprüfung und Build stören. Empfehlung: Repo nach z. B. `~/dev/tresen-ai` verschieben oder „Schreibtisch & Dokumente“ in iCloud deaktivieren. `.gitignore` schließt solche Kopien aus; bereits entstandene Kopien wurden nicht gelöscht, sondern außerhalb des Repos abgelegt.

### T1 Kampagnenversand über Chatwoot gegen echtes WhatsApp prüfen (Aufgabe 13)
- **Was:** `src/server/campaigns/sender.ts` (`createChatwootSender`) legt Kontakt + Gespräch mit `template_params` an. Lokal nur gegen den Demo-Sender getestet; das Format der Vorlagenparameter muss mit einer freigegebenen Meta-Vorlage und einer echten WhatsApp-Inbox verifiziert werden.
- **Wo:** Kanäle → WhatsApp-Inbox-ID + API-Token eines Inbox-Nutzers eintragen; Testkampagne mit 1 Empfänger (eigene Nummer, Einwilligung).
- **Abhängig von:** H4 (Meta/WhatsApp), H8 (Chatwoot)

### T2 Vorlagenstatus aus Meta/Chatwoot synchronisieren
- **Umgesetzt (Aufgabe 41):** Ist „Meta: Vorlagen & Lead-Anzeigen“ verbunden (Einstellungen → Verbindungen), übernimmt Tresen den Status stündlich aus Meta. Vorlagen, die es bei Meta nicht gibt, gelten nicht als freigegeben. Ohne Verbindung bleibt es bei der Pflege von Hand.

### T3 E-Mail an Inhaber·innen (SMTP)
- **Umgesetzt (Aufgabe 46):** Budgetwarnung (80 %/100 %) und „Neue Anfrage“ gehen per E-Mail an Inhaber·in und Admins, sobald SMTP gesetzt ist. Ohne SMTP wird nichts versendet; Einstellungen → Verbindungen zeigt „E-Mails richten wir gerade ein“.
- **Was fehlt:** ein SMTP-Zugang (z. B. derselbe Dienst wie für Supabase Auth, H3) mit eingerichteter Absender-Domain (SPF, DKIM, DMARC – sonst landen Mails im Spam).
- **Env (`app.env`):** `SMTP_HOST`, `SMTP_PORT` (587 mit STARTTLS oder 465 mit `SMTP_SECURE=true`), `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` (z. B. `Tresen AI <hallo@tresen.ai>`).
- **Danach testen:** Im Staging eine Testanfrage in einem Handwerks-Betrieb auslösen → E-Mail „Neue Anfrage“ kommt an; Audit-Log zeigt `email.sent`. Einladungen ans Team laufen weiter über Supabase Auth (H3).

### T4 Kostenannahmen pflegen
- WhatsApp-Preise von Meta regelmäßig mit der offiziellen Preisliste (developers.facebook.com → WhatsApp → Pricing, Land Deutschland) abgleichen und bei Änderungen setzen: `META_PRICE_MARKETING_EUR` (Standard 0,1131 €), `META_PRICE_UTILITY_EUR` (0,0456 €), `META_PRICE_SERVICE_EUR` (0,0456 €), `META_FREE_SERVICE_CONVERSATIONS` (1000 je Monat). Meta rechnet in USD/EUR je nach Konto und stellt Modelle gelegentlich um (z. B. Abrechnung je Nachricht statt je Gespräch) – dann Berechnung in `src/domain/kpis.ts → whatsappSavings` prüfen.
- `COST_MODEL_EUR_PER_1K_TOKENS` auf den aktuellen Modellpreis setzen. Marketing-Preis und Modellpreis bestimmen den Budgetverbrauch; `COST_WHATSAPP_TEMPLATE_EUR` ist veraltet (wird noch als Marketing-Preis gelesen).

### T5 Offene Funktionslücken (kein Blocker für den Pilot)
- Team-Antworten aus der App (Testchat) werden bei Chatwoot-Gesprächen über die Outbox zugestellt; das Team arbeitet aber vorgesehen in der Inbox.
- Chatwoot-Dashboard-App (Verwaltung in der Inbox eingebettet) ist optional und nicht umgesetzt; CSP erlaubt derzeit kein Einbetten (`frame-ancestors 'none'`).
- Magicline-Adapter ist ein Stub (H6). Besuche (Check-ins) liefert nur Magicline; der eigene Kalender kennt keine Besuche → Reaktivierung nutzt „Letzter Besuch“ aus dem Import.
- Mitgliedschaftslink zeigt auf eine Demo-Anmeldeseite; echte Anmeldung hängt von der Studiosoftware ab.

### T6 Team selbst einladen
- Umgesetzt (Aufgabe 27): Einstellungen → Team → „Teammitglied einladen“ (Rolle Team/Admin), Einladung annehmen unter
  `/einladung?token=…`, Mitglieder entfernen. Der Versand läuft über Supabase Auth (Einladungs-Mail bzw. Anmeldelink für
  bestehende Konten) und braucht SMTP in Supabase (H3). Kommt keine Mail an, zeigt die App den Link zum Kopieren.
- Offen: Teammitglieder werden **nicht** automatisch als Agent in der Team-Inbox (Chatwoot) angelegt – sie antworten in der App.
  Wer zusätzlich in Chatwoot arbeiten soll, dort als Agent einladen.

### T7 Branchen pflegen und erweitern
- **Was:** Inhalte der 30 Branchenpakete (Wörterbuch, Fragebogen-Beispiele, Leistungen, Vorlagen, Landingpage-Texte) fachlich gegenlesen lassen – idealerweise je Branche von jemandem aus der Praxis. Quelle: `scripts/branch-packages/catalog.ts`; Änderungen als **neue** Migration (`pnpm branches:sql`), siehe docs/ARCHITECTURE.md → „Eine neue Branche anlegen“.
- **Vorlagen bei Meta:** Die Zurückholen-Vorlage jedes Pakets muss je Betrieb bei Meta freigegeben werden (H4, T2).
- **Entscheidung:** Welche Unterseiten sollen zum Start indexiert werden? Alle 14 stehen in `sitemap.xml`.

### T8 Bewusst offene Punkte der Buchungsmodelle
- **Stay:** eine Einheit je Buchung (keine „zwei E-Bikes“ in einem Schritt), keine Preise je Nacht (Preise stehen im Wissen), feste Zeiten Anreise 15 Uhr / Abreise 11 Uhr bzw. Tagesmiete 8–20 Uhr. Für Hotels mit Kanalmanager folgt die Anbindung (Beds24/Apaleo) in Phase B – bis dahin Doppelbuchungen mit Portalen organisatorisch vermeiden oder den externen Buchungslink nutzen.
- **Lead:** Anfragen werden in der App abgearbeitet; eine Benachrichtigung per E-Mail an das Team folgt mit dem E-Mail-Konnektor (Phase B).
- **Externer Buchungslink:** Die App prüft nur das Format (https). Ob der Link stimmt, sieht die Inhaberin im Testchat.

### T9 Terminerinnerung, Absage und Umbuchung (Aufgabe 49)
- **Vorlage bei Meta anlegen (je Betrieb, ca. 10 Minuten + Freigabe):** Name `termin_erinnerung`, Kategorie „Utility“, Sprache Deutsch, Text mit `{{1}}` = Vorname und `{{2}}` = Leistung und Zeitpunkt, z. B. „Hallo {{1}}, kurze Erinnerung: {{2}}. Antworte hier, wenn du verschieben oder absagen möchtest.“ In Tresen als freigegebene Hinweis-Vorlage eintragen (bis zum Vorlagen-Abgleich, T2, von Hand in `message_templates`).
- **Ohne Vorlage** wird bei WhatsApp nur erinnert, wenn die letzte Nachricht der Kundin höchstens 23 Stunden alt ist (freie Nachricht, kostenlos). Sonst entfällt die Erinnerung – in der Buchung steht „Nachrichtenfenster geschlossen“. Web-Chat und E-Mail kennen kein Fenster.
- **Gegen echtes WhatsApp prüfen:** Der Versand der Vorlage läuft über Chatwoot (`template_params` an einer Nachricht im bestehenden Gespräch). Wie bei T1 einmal mit echter Nummer testen; Kosten je Hinweis-Vorlage kommen aus `META_PRICE_UTILITY_EUR`.
- **Warteliste (Aufgabe 50):** zweite Hinweis-Vorlage `warteliste_frei` (Kategorie „Utility“, `{{1}}` = Vorname, `{{2}}` = Leistung und Zeitpunkt), z. B. „Hallo {{1}}, es ist etwas frei geworden: {{2}}. Antworte mit Ja, dann buche ich für dich.“ Ohne Vorlage gilt dieselbe Fenster-Regel wie bei der Erinnerung – wer nicht erreichbar ist, wird übersprungen und die nächste Person ist dran. Angebote gehen nur zwischen 8 und 21 Uhr raus; der Platz bleibt 2 Stunden reserviert. Wartelisten-Einträge stehen in der Datenauskunft je Kontakt; beim Anonymisieren enden offene Einträge.
- **Bewusst einfach:** Kund·innen können bis zum Beginn absagen oder verschieben. Eine Frist („bis 24 Stunden vorher“) steht bisher nur im Wissen („Termine & Absagen“) und wird nicht technisch erzwungen. Wer erst innerhalb der Erinnerungszeit bucht, bekommt keine Erinnerung.

### T10 Mehrsprachigkeit (Aufgabe 51)
- **Was fest steht:** Die Sprache der Kundin (Deutsch, Englisch, Türkisch, Russisch, Polnisch, Arabisch, Ukrainisch) erkennt der Server ohne Modell und speichert sie am Gespräch. KI-Hinweis, Abmeldebestätigung, Gesundheitshinweis, Übergabe- und Fehlertext gibt es in allen sieben Sprachen; Abmeldung, Ja/Nein und Gesundheitsangaben werden in allen Sprachen deterministisch erkannt.
- **Was das Modell übernimmt:** Antworten aus dem (deutschen) Wissen in der Sprache der Kundin – das braucht ein freigegebenes Modell (H-Abschnitt Anthropic/OpenAI). Im Demo-Modus sagt die Assistentin ehrlich, dass sie inhaltlich nur Deutsch kann, und bietet das Team an.
- **Vor dem Start prüfen lassen (ca. 1 Stunde je Sprache):** Die festen Texte in `src/domain/voice.ts` (`TRANSLATED`) einmal von Muttersprachler·innen gegenlesen lassen.
- **Auch in der Sprache der Kundin:** Terminerinnerung, Warteliste, Anzahlung, Einwilligungsfragen, Bewertungsbitte, Buchungs- und Anmeldelink – samt Datum (`src/domain/voice-translations.ts`). Vorlagen außerhalb des 24-Stunden-Fensters gehen in der Sprache, in der sie bei Meta freigegeben sind.
- **Bewusst offen:** Die Erinnerung nach dem Anmeldelink (Fitness) ist deutsch; die Oberfläche fürs Team bleibt deutsch und übersetzt fremdsprachige Nachrichten nicht.

### T11 Öffnungszeiten & Feiertage (Aufgabe 52)
- Je Betrieb unter Einstellungen → „Öffnungszeiten & Feiertage“ eintragen (2 Minuten): Zeiten je Wochentag, Bundesland, geschlossene Tage. Ohne Eintrag bleibt der allgemeine Übergabetext („in der Regel während unserer Öffnungszeiten“) – die Assistentin behauptet dann nichts.
- Enthalten sind die gesetzlichen Feiertage aller 16 Bundesländer. Nicht enthalten sind Feiertage einzelner Gemeinden (Mariä Himmelfahrt in Teilen Bayerns, Fronleichnam in Teilen Sachsens und Thüringens, Augsburger Friedensfest) – dafür „Geschlossene Tage“ nutzen.
- Die Öffnungszeiten steuern nur die Auskunft und die Erwartung bei der Übergabe. Buchbare Zeiten kommen weiter aus den Zeiten der Ressourcen.

### T12 Bewertungsbitte (Aufgabe 53)
- Standard aus. Je Betrieb unter Assistentin → Verhalten einschalten und den Link zur Bewertungsseite (z. B. Google-Profil) eintragen.
- Die Assistentin fragt nach der Buchung einmal um Erlaubnis; nur mit „Ja“ geht 2 bis 48 Stunden nach dem Termin eine Bitte raus – höchstens eine je Termin und je Person in 90 Tagen, nie nach einer Abmeldung.
- Für WhatsApp außerhalb des 24-Stunden-Fensters: Hinweis-Vorlage `bewertung_bitte` (`{{1}}` = Vorname, `{{2}}` = Link). **Vorher klären:** Meta stuft Bewertungsbitten teils als Werbung ein – wird die Vorlage nicht als „Utility“ freigegeben, bleibt es bei Bitten im offenen Fenster.
- Bewusst offen: Die Erlaubnis lässt sich bisher nur durch die Kundin selbst („Stopp“) widerrufen, nicht über die Kontaktkarte; die Texte sind deutsch.

### T13 Wochenbericht (Aufgabe 54)
- Läuft automatisch, sobald SMTP eingerichtet ist (T3): montags ab 7 Uhr an Inhaber·in und Admins, je Betrieb und Woche einmal. Wochen ohne Aktivität werden nicht gemeldet. Abbestellen: Einstellungen → Verbindungen.
- Inhalt: Gespräche, Antworten der Assistentin, Buchungen bzw. Anfragen, geschätzte Zeitersparnis (Antworten × Minuten je Antwort aus den Einstellungen des Betriebs) und wartende Übergaben – ohne Namen oder Inhalte von Kund·innen.

### T14 Beobachtbarkeit (Aufgabe 58)
- **Logs:** eine JSON-Zeile je Ereignis auf der Standardausgabe (`docker compose logs app`). Keine Namen, Nummern, Adressen oder Nachrichtentexte – der Logger verwirft solche Felder und macht Nummern/Adressen in Fehlertexten unkenntlich (Test `tests/unit/observability.test.ts`).
- **Healthcheck:** `/api/health` meldet `config`, `database`, `chatwoot`, `redis` einzeln als `ok`/`down`/`not_configured`. 503 nur ohne Konfiguration oder Datenbank; fällt die Team-Inbox oder Redis aus, bleibt es bei 200 mit `degraded` (damit kein Neustart ausgelöst wird). Für die Überwachung von außen auf `status` prüfen, nicht nur auf den HTTP-Code.
- **Sentry (optional, 5 Minuten):** Projekt anlegen, DSN als `SENTRY_DSN` in `deploy/app.env`. Gesendet werden nur Ereignisname, Fehlerart und bereinigte Meldung. Ohne DSN passiert nichts.

### T15 Sicherheit (Aufgabe 59)
- **Redis für Rate-Limits (5 Minuten):** `REDIS_URL` in `deploy/app.env` setzen – derselbe Redis wie die Team-Inbox, eigene Datenbank-Nummer: `redis://:<REDIS_PASSWORD>@redis:6379/3`. Ohne Eintrag zählt jede Instanz für sich (für eine Instanz ausreichend).
- **Zwei-Faktor-Anmeldung:** Jede Person schaltet sie unter Einstellungen → „Sicherheit deines Kontos“ selbst ein. **Entscheidung:** für Inhaber·innen verpflichtend machen? (bisher Empfehlung). In Supabase Cloud unter Authentication → MFA prüfen, dass TOTP aktiv ist.
- **Handy verloren:** Faktor im Supabase-Dashboard entfernen (Authentication → Users → Person → Factors). Wiederherstellungscodes gibt es nicht.
- Stand und offene Punkte: `docs/SECURITY.md` Abschnitt 9.

### T16 Sicherung, Wiederherstellung, Testumgebung (Aufgaben 60, 61)
- **Geprüft:** Wiederherstellung der App-Datenbank in eine leere Datenbank (`pnpm backup:check`, auch in der CI): Zeilen, Prüfsumme der Nachrichten, RLS, Richtlinien, Rechte und Funktionen stimmen überein; ohne Anmeldung ist nichts sichtbar.
- **Noch zu tun (H9, rund 1 Stunde):** nächtlichen Lauf von `scripts/backup-app-db.sh` auf dem Server einrichten (Cron), Ablage verschlüsselt außerhalb des Servers; einmal im Quartal die Wiederherstellung in ein leeres Supabase-Projekt üben (`RESTORE_SCHEMAS="public private"`, Konten stellt Supabase wieder her bzw. werden neu eingeladen).
- **Testumgebung:** `docs/STAGING.md` – Einrichtung (rund 1 Stunde), `scripts/staging-check.sh <Adresse>` und die Checkliste von Hand vor jeder Veröffentlichung.

### T17 Meta: Vorlagen und Lead-Anzeigen (Aufgabe 41)
- **Auf dem Server (einmalig, 15 Minuten):** in der Meta-App unter App-Einstellungen das App-Geheimnis kopieren → `META_APP_SECRET`; ein eigenes Verify-Token (mind. 16 Zeichen) wählen → `META_WEBHOOK_VERIFY_TOKEN`. In der Meta-App unter Webhooks das Objekt „Page“ mit dem Feld `leadgen` abonnieren; Adresse `<APP_BASE_URL>/api/channels/meta`, Verify-Token wie oben.
- **Je Betrieb (10 Minuten):** im Meta Business Manager einen Systemnutzer mit Zugriff auf das WhatsApp-Konto (und die Seite für Lead-Anzeigen) anlegen, Token mit `whatsapp_business_management` (und `leads_retrieval`, `pages_manage_ads`, `pages_show_list`) erzeugen. In Tresen: Einstellungen → Verbindungen → Meta → „Verbinden“: WABA-ID, Seiten-ID, Token. Tresen prüft sofort bei Meta und speichert das Token verschlüsselt.
- **Einwilligung:** Ein Lead wird immer als Kontakt angelegt (Herkunft „Lead-Anzeige“). Werbung per WhatsApp ist nur erlaubt, wenn das Formular ein eigenes Einwilligungsfeld hat (Name enthält z. B. `einwilligung`, `consent`, `whatsapp`) und es bejaht wurde. **Formular entsprechend bauen.**
- **Erstkontakt:** Am besten schreibt der Lead selbst (Anzeige mit WhatsApp-Knopf). Schreibt er nicht, meldet sich die Assistentin nach der eingestellten Zeit (Einstellungen → Verbindungen: nie, 1 Stunde, 2 Stunden, nächster Tag; Standard 2 Stunden) **einmal** mit der freigegebenen Werbe-Vorlage `lead_begruessung` (`{{1}}` = Vorname) – nur mit Einwilligung aus dem Formular, im Budget, höchstens eine Werbe-Nachricht je Person und Quartal, zwischen 8 und 21 Uhr. Ohne freigegebene Vorlage wird gewartet, nach einer Woche verfällt der Anlass. Verbinden per Token statt Facebook-Login, weil ein Systemnutzer-Token nicht abläuft; ein Login-Dialog kann nach der App-Prüfung durch Meta folgen.
- **Nicht durch Doku belegt:** Wo Chatwoot das `referral` einer Click-to-WhatsApp-Anzeige im Webhook durchreicht. Tresen prüft die naheliegenden Stellen; mit einer echten Anzeige einmal testen (Kontakt sollte Herkunft „WhatsApp-Anzeige“ zeigen).
- `META_GRAPH_VERSION` (Standard `v24.0`) bei Abkündigung anheben.

### T18 Öffentliche Demo (Render) – im selben Supabase-Projekt wie der Echtbetrieb
- **Ein Projekt, zwei Instanzen:** Demo und Echtbetrieb teilen sich ein Supabase-Projekt; getrennt über `businesses.is_demo` (Planer, Versand, Anmeldung, Reset). Aufbau, Umgebungsvariablen je Instanz und der Zeitpunkt für ein eigenes Pro-Projekt (erster zahlender Betrieb): `docs/STAGING.md`.
- **Schalter:** `PUBLIC_DEMO=true` (nur mit `APP_MODE=demo`). Wirkung: Knopf „Demo ansehen“ auf Startseite und Anmeldung (ein Klick, kein Passwort – der Server meldet den fiktiven Demo-Zugang über einen einmaligen Link an), Reset der Demo-Daten beim nächsten Zugang, wenn der letzte länger als eine Stunde her ist, keine Indexierung (`robots.txt` und Kopfzeile `X-Robots-Tag`).
- **Gesperrt in der öffentlichen Demo** (auf dem Server, mit einem verständlichen Satz): Team einladen/entfernen, Registrierung und neuer Betrieb, Kanäle und Team-Inbox verbinden, MCP-Zugänge, Kalender- und Meta-Verbindungen, Kalender-Abos, Kontakte importieren und anonymisieren, Aufbewahrungsfrist, Zahlungen, Modellwahl, Zwei-Faktor-Anmeldung.
- **Selbstheilung:** Jeder Reset stellt das Passwort der Demo-Konten wieder her (`SEED_STAFF_PASSWORD`) und entfernt zweite Faktoren – falls jemand sie direkt über die Schnittstelle von Supabase verändert hat. Der Ein-Klick-Zugang braucht das Passwort nicht.
- **Render:** `render.yaml` im Repository beschreibt den Dienst. Wichtig ist der Start `node .next/standalone/server.js` (statt `next start`) samt Kopieren von `.next/static` im Build. Im Dashboard ergänzen: `PUBLIC_DEMO=true`, `SEED_STAFF_PASSWORD`, `HOSTNAME=0.0.0.0`; Build- und Start-Befehl wie in `render.yaml`.
- **Migrationen:** Das Demo-Projekt bekommt jede neue Migration von Hand. Alle Migrationen ab `20261111160000` sind idempotent geschrieben (mehrfach einspielbar).
- **Prüfen:** `E2E_PUBLIC_DEMO=1 E2E_PORT=3197 E2E_COMMAND="PUBLIC_DEMO=true pnpm exec next dev --port 3197" pnpm exec playwright test e2e/public-demo.spec.ts --project=desktop --no-deps`

## Go-Live-Reihenfolge

Abhaken von oben nach unten. Die App ist umgesetzt und getestet; offen sind nur Punkte, die **Zugänge, Verträge oder
Entscheidungen** brauchen. Details je Punkt oben (H = Zugang, R = Recht, T = Technik). Aufwand = Arbeitszeit ohne
Wartezeit auf Dritte.

### Phase 1 – Grundlagen (Woche 1)
| # | Was | Art | Aufwand |
|---|---|---|---|
| 1 | **R2** Markenrecherche „Tresen AI“; Domain **H2** registrieren | Vertrag | 1 h + Kanzlei |
| 2 | **R1/R3/H10** Anwalt: AVV, Datenschutzerklärung, AGB, Impressum, Einwilligungs- und Abmeldetexte, Rechtsgrundlage für Werbung (**R4**) und Bewertungsbitten (**T12**) | Vertrag | 2 h + Kanzlei |
| 3 | **H3** Supabase: bis zum ersten zahlenden Betrieb das gemeinsame Projekt (Demo + Echtbetrieb, `docs/STAGING.md`); Auth-Einstellungen nach `docs/SECURITY.md`. Mit dem ersten zahlenden Betrieb: eigenes **Pro**-Projekt (Frankfurt), `supabase db push`, Daten umziehen | Zugang | 2 h (Umzug: 2 h) |

### Phase 2 – Infrastruktur (Woche 1–2)
| # | Was | Art | Aufwand |
|---|---|---|---|
| 4 | **H1** Server in Deutschland, Firewall 22/80/443, Docker | Zugang | 1 h |
| 5 | DNS `app.` und `inbox.` → Server; `deploy/.env`, `app.env`, `chatwoot.env` aus den Vorlagen (`openssl rand …`); `APP_ENCRYPTION_KEY` und `CRON_SECRET` im Passwort-Manager sichern | Zugang | 1 h |
| 6 | `docker compose up -d --build`; `/api/health` meldet `ok` | – | 30 min |
| 7 | **H8** Chatwoot: Super-Admin, Platform-App → `CHATWOOT_PLATFORM_TOKEN` | Zugang | 1 h |
| 8 | **T15** `REDIS_URL` setzen (geteilte Rate-Limits); `TRUSTED_PROXY_HEADER=x-real-ip` (Caddy); **T14** optional `SENTRY_DSN` | Zugang | 15 min |
| 8a | Supabase Auth im Dashboard nach der Tabelle in `docs/SECURITY.md` (Passwortlänge, Leaked Password Protection, Site URL, Redirect URLs inkl. `/auth/bestaetigen`, SMTP, Vorlagen „Reset Password“ und „Change Email Address“ aus `supabase/templates/` (geht erst mit eigenem SMTP), MFA, Rate Limits); Cloudflare Turnstile anlegen → `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` | Zugang | 45 min |
| 9 | **T3** SMTP-Zugang eintragen (Budgetwarnung, neue Anfrage, Wochenbericht **T13**) | Zugang | 30 min |
| 10 | **H9/T16** Nächtliche Sicherung der App-Datenbank einrichten, verschlüsselt außerhalb des Servers; einmal Wiederherstellung üben | Zugang | 1–2 h |
| 11 | **T16** Testumgebung nach `docs/STAGING.md` aufsetzen; `scripts/staging-check.sh` grün | Zugang | 1 h |
| 12 | Uptime-Überwachung auf `/api/health` (auf `status` prüfen, nicht nur den HTTP-Code) | Zugang | 15 min |

### Phase 3 – Kanäle & KI (Woche 2–3, Prüfungen bei Meta können dauern)
| # | Was | Art | Aufwand |
|---|---|---|---|
| 13 | **H4** Meta-Business-Verifizierung, Meta-App, Embedded Signup; Werte in Chatwoot und `META_*` in der App | Zugang | 3 h + Prüfung |
| 14 | **T17** `META_APP_SECRET`, `META_WEBHOOK_VERIFY_TOKEN`; Webhook „Page → leadgen“ auf `/api/channels/meta` | Zugang | 15 min |
| 15 | **T9/T12** Hinweis-Vorlagen bei Meta einreichen: `termin_erinnerung`, `warteliste_frei`, optional `bewertung_bitte` | Zugang | 30 min + Freigabe |
| 16 | **H5** Anthropic: DPA prüfen, API-Key, `ASSISTANT_PROVIDER=anthropic`, Bedingungen bestätigen; **T4** Kostenwerte | Vertrag/Zugang | 1 h |
| 17 | **T10** Feste Übersetzungen (6 Sprachen, `src/domain/voice.ts` und `voice-translations.ts`) muttersprachlich gegenlesen lassen | Entscheidung | 1–2 h je Sprache |
| 18 | **H11** Google- und Microsoft-OAuth-Anwendungen anlegen (Kalender) | Zugang | 2 h + Prüfung |
| 19 | In der Testumgebung: Checkliste aus `docs/STAGING.md` von Hand durchgehen (eigene Nummer) | – | 1 h |

### Phase 4 – Abrechnung (parallel zu Phase 3)
| # | Was | Art | Aufwand |
|---|---|---|---|
| 20 | **H7** Stripe: Sandbox → Produkte, Preise, Coupon, Portal, Webhook; `plans.stripe_price_id`; Steuern mit Steuerberatung; dann Live-Schlüssel (`rk_live_…`) | Vertrag/Zugang | 3 h |
| 21 | **H7** Stripe Connect aktivieren, Plattformprofil, Webhook für verbundene Konten (`STRIPE_CONNECT_WEBHOOK_SECRET`) – Anzahlungen | Vertrag/Zugang | 2 h + Prüfung |

### Phase 5 – Pilot (ab Woche 3–4)
| # | Was | Art | Aufwand |
|---|---|---|---|
| 22 | Pilotbetriebe gewinnen; AVV unterschreiben; Einrichtung nach `docs/PILOT.md` B | Vertrag | je 1 h |
| 23 | Je Betrieb: Öffnungszeiten und Bundesland (**T11**), Erinnerung (**T9**), optional Bewertungsbitte (**T12**), Meta verbinden (**T17**) | – | 20 min |
| 24 | **T1** Kampagnen- und Vorlagenversand einmal gegen echtes WhatsApp prüfen (eigene Nummer) | – | 30 min |
| 25 | **Entscheidung:** Zwei-Faktor-Anmeldung für Inhaber·innen verpflichtend? (**T15**) | Entscheidung | – |
| 26 | **Entscheidung:** Welche Branchensoftware zuerst anbinden? (`docs/INTEGRATIONS.md`; **H6** Magicline beantragen, sobald ein Pilotbetrieb sie nutzt) | Entscheidung/Vertrag | – |
| 27 | Wöchentliche Pilot-Routine (`docs/PILOT.md` D); Pilotende: Erfolgskriterien (E) → Entscheidung über den öffentlichen Start (Indexierung der Landingpages, Preise, kleiner Einstiegstarif – `docs/COMPETITION.md`) | Entscheidung | – |

### Bewusst offen (kein Blocker für den Pilot)
- Telefon (`docs/TELEPHONY.md`), Clients für Branchensoftware (`docs/INTEGRATIONS.md`).
- CSP mit Nonces, Wiederherstellungscodes für die Zwei-Faktor-Anmeldung (`docs/SECURITY.md` Abschnitt 9).
