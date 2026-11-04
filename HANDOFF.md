# HANDOFF – was ein Mensch tun muss

Alles hier kann der Code nicht selbst erledigen (Zugänge, Verträge, Käufe, Rechtliches).
Die App läuft ohne diese Punkte im Demo-Modus mit Mocks weiter; fehlende Konfiguration
führt in Production zu einer klaren Fehlerseite bzw. einem deaktivierten Bereich – nie zu einem stillen Fallback.

Format je Eintrag: **Was** · **Wo** · **Env-Variablen danach** · **Abhängige Aufgabe**

> Wird laufend gepflegt. Die geordnete Go-Live-Reihenfolge steht am Ende (wird mit Aufgabe 16 finalisiert).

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
- **Abhängig:** alle (Echtbetrieb)

### H4 Meta Business / WhatsApp Cloud API / Instagram / Messenger
- **Was:** Meta-Business-Verifizierung, Meta-App (Typ Business) mit WhatsApp, Instagram, Messenger; Tech-Provider-Status für Embedded Signup beantragen; Konfigurations-ID für Embedded Signup anlegen.
- **Wo:** business.facebook.com, developers.facebook.com
- **Env:** in Chatwoot (Super-Admin → Einstellungen): `WHATSAPP_APP_ID`, `WHATSAPP_CONFIGURATION_ID`, `WHATSAPP_APP_SECRET`, `FB_APP_ID`, `FB_APP_SECRET`, `FB_VERIFY_TOKEN`, `IG_VERIFY_TOKEN`; in der App: `META_APP_ID`, `META_EMBEDDED_SIGNUP_CONFIG_ID`
- **Abhängig:** 11 (echte Kanäle), 13 (Vorlagen freigeben lassen), 14 (Embedded Signup)

### H5 Anthropic (Claude Haiku)
- **Was:** Organisation anlegen, Zahlungsmittel, API-Key erzeugen, Datenverarbeitungsbedingungen (DPA) prüfen/akzeptieren.
- **Wo:** console.anthropic.com
- **Env:** `ASSISTANT_PROVIDER=anthropic`, `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL=claude-haiku-5-5` (Standard), `ANTHROPIC_PROCESSING_TERMS_CONFIRMED=true` – erst nach geprüfter DPA setzen; ohne diese Werte bleibt der deterministische Mock aktiv
- **Danach testen:** Testchat im Demo-Studio mit `APP_MODE=connected` (Staging), Kosten in „Übersicht“ prüfen
- **Abhängig:** 12 (echtes Modell statt Mock)

### H6 Magicline-API
- **Was:** Partner-/API-Zugang bei Magicline beantragen (je Studio Freigabe durch das Studio), Base-URL und API-Key erhalten, Testmandant.
- **Wo:** Magicline Partner-Programm / Open API
- **Env:** `MAGICLINE_API_BASE_URL`, `MAGICLINE_API_KEY` (später pro Studio verschlüsselt)
- **Code:** `src/server/crm/magicline.ts` ist ein Stub (Demo: fiktive Daten, Connected: klare Fehlermeldung). Mit API-Doku die Methoden `findContacts`, `getContact`, `listVisits` und `scheduling` gegen die echte API implementieren; Tests in `tests/db/mcp.test.ts` erweitern
- **Abhängig:** 12 (Adapter ersetzt Stub)

### H7 Stripe
- **Was:** Account (DE), Produkte/Preise für Start (249 €) und Pro (449 €) anlegen, Kundenportal aktivieren, Webhook-Endpunkt `https://app.tresen.ai/api/stripe/webhook` (Events: `checkout.session.completed`, `customer.subscription.*`, `invoice.*`).
- **Wo:** dashboard.stripe.com
- **Env:** `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, Preis-IDs in Tabelle `plans.stripe_price_id`
- **Abhängig:** 14

### H8 Chatwoot-Instanz (nach H1/H2)
- **Was:** Super-Admin anlegen, Platform-App erzeugen (Token für die Kontoanlage), Installationsname/Logo setzen, Registrierung deaktivieren.
- **Wo:** `https://inbox.tresen.ai/super_admin`
- **Env:** `CHATWOOT_PLATFORM_TOKEN` (für die automatische Kontoanlage, Aufgabe 14), `APP_ENCRYPTION_KEY` (32 Byte, base64, `openssl rand -base64 32`, sicher aufbewahren); `CHATWOOT_BASE_URL`/`CHATWOOT_PUBLIC_URL` setzt docker-compose
- **Pro Studio (bis Aufgabe 14 automatisiert):** Account, Kanal, Team „Empfang“, Agent Bot anlegen und in der App unter „Kanäle“ verbinden – Schritt-für-Schritt in deploy/README.md
- **Nicht setzen:** `SAFE_FETCH_ALLOW_PRIVATE_NETWORK` (nur lokal)
- **Abhängig:** 11, 14

### H9 Offsite-Backup
- **Was:** Hetzner Storage Box (oder S3-kompatibler Speicher in der EU) buchen; nächtliche Kopie von `deploy/backups/` per `restic`/`rsync` (Cronjob auf dem Host) einrichten; Wiederherstellung einmal testen.
- **Wo:** console.hetzner.cloud → Storage Box
- **Env:** keine in der App; Zugangsdaten nur auf dem Server (`/root/.restic-env`, `chmod 600`)
- **Abhängig:** 10 (Betrieb), 16 (Go-Live)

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

### T1 Kampagnenversand über Chatwoot gegen echtes WhatsApp prüfen (Aufgabe 13)
- **Was:** `src/server/campaigns/sender.ts` (`createChatwootSender`) legt Kontakt + Gespräch mit `template_params` an. Lokal nur gegen den Demo-Sender getestet; das Format der Vorlagenparameter muss mit einer freigegebenen Meta-Vorlage und einer echten WhatsApp-Inbox verifiziert werden.
- **Wo:** Kanäle → WhatsApp-Inbox-ID + API-Token eines Inbox-Nutzers eintragen; Testkampagne mit 1 Empfänger (eigene Nummer, Einwilligung).
- **Abhängig von:** H4 (Meta/WhatsApp), H8 (Chatwoot)

### T2 Vorlagenstatus aus Meta/Chatwoot synchronisieren
- Derzeit markiert Inhaber·in „Von Meta freigegeben“ manuell. Sobald WhatsApp angebunden ist: Status aus der Chatwoot-Inbox (`message_templates`) übernehmen.

### T3 Budget-Warnung per E-Mail
- Warnungen (80 %/100 %) erscheinen in der App und im Audit-Log. E-Mail-Versand braucht einen Mail-Dienst (SMTP, z. B. derselbe wie für Supabase Auth): `SMTP_*` in `app.env`, dann `src/server/billing/budget.ts → recordBudgetAlerts` um Versand ergänzen.

### T4 Kostenannahmen pflegen
- `COST_WHATSAPP_TEMPLATE_EUR` (Standard 0,11 €, Meta-Preis DE Marketing, Näherung) und `COST_MODEL_EUR_PER_1K_TOKENS` an aktuelle Preise anpassen – sie bestimmen den Budgetverbrauch.

## Go-Live-Reihenfolge
_(wird mit Aufgabe 16 finalisiert)_
