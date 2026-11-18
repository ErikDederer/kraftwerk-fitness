# Sicherheit – Tresen AI

> Stand: Prototyp. Umgesetzte Maßnahmen sind mit Tests belegt (siehe unten). „Production-ready“ ist nur, was in Abschnitt 9 nicht als offen markiert ist.

## 1. Bedrohungsmodell (Kurzfassung)

| Bedrohung | Maßnahme |
|---|---|
| Zugriff auf fremde Studiodaten (IDOR, Mandantenwechsel) | RLS auf **allen** Tabellen über `staff_memberships`; zusammengesetzte FKs `(studio_id, id)`; `studio_id` per Trigger unveränderlich; jede Server-Abfrage zusätzlich mit `studio_id`-Filter |
| Rechteausweitung | Mitgliedschaften für Nutzer unveränderlich (keine insert/update/delete-Rechte, Trigger); keine Selbstregistrierung; `user_metadata` wird nie für Berechtigungen genutzt |
| Missbrauch der Service-Rolle | nur serverseitig (`server-only`), nur für Kanal/Jobs oder **nach** expliziter Prüfung über RLS; Kanal-Funktionen erhalten `studio_id` aus vertrauenswürdigem Kontext und prüfen Zugehörigkeit |
| Prompt Injection / Modellfehler | Modell entscheidet nichts Sicherheitsrelevantes; strikte Werkzeug-Schemas ohne Kunden-/Studio-IDs; Buchung nur nach serverseitiger Vorauswahl + Zustimmung in der aktuellen Nachricht; Links nur vom Server; Ausgabefilter entfernt fremde Links/HTML; Limits für Werkzeugaufrufe, Zeit, Tagesbudget |
| Verspätete KI-Antwort nach Übernahme durch Team | `ai_epoch` wird bei jeder Übernahme/Rückgabe erhöht; `assistant_append_message` sendet nur bei unveränderter Epoche (Zeilensperre) |
| Doppelte Buchung / Überschneidung | Exclusion Constraint `tstzrange … &&` je Trainer für bestätigte Termine; Idempotenzschlüssel (unique) |
| Doppelte Webhook-/Provider-Ereignisse | `inbound_events (provider, external_id)` unique; Signaturprüfung `X-Hub-Signature-256` (HMAC-SHA256, konstante Zeit); Frischeprüfung |
| CSRF | Server Actions nur per POST mit Origin/Host-Prüfung durch Next.js; SameSite=Lax-Cookies |
| XSS | React escapt; kein `dangerouslySetInnerHTML` für Nachrichten; nur Links zur eigenen Origin klickbar; CSP |
| Session-Diebstahl | Supabase-Session-Cookies `httpOnly`, `Secure` (Production), `SameSite=Lax`; Browser spricht nie direkt mit Supabase (`connect-src 'self'`) |
| Brute Force / Kostenmissbrauch | Rate-Limits für Login (IP + E-Mail), Simulator, Team-Aktionen, Exporte; Tageslimit für Modellaufrufe |
| Fehlkonfiguration | Env-Validierung: fehlende Konfiguration → Fehlerseite, kein stiller Demo-Fallback; Demo in Production nur mit `DEMO_ALLOW_PRODUCTION=true`; OpenAI nur mit bestätigtem Modell + bestätigten Verarbeitungsbedingungen |
| Secrets im Repo/Bundle | `.env*` ignoriert; `scripts/check-secrets.sh` lokal und in CI; Service-Schlüssel nur in `server-only`-Modulen; nur `NEXT_PUBLIC_SUPABASE_URL`/Publishable Key wären öffentlich |

## 2. Rollen

| Rolle | Rechte |
|---|---|
| `owner` / `admin` | alles inkl. Wissen & Regeln, Schalter, Audit-Log, Export, Anonymisierung, Aufbewahrung |
| `staff` | Gespräche lesen/übernehmen/beantworten, Notizen, Widerspruch erfassen, Termine absagen, Abschluss bestätigen |

Mitgliedschaften werden ausschließlich über die Service-Rolle verwaltet (z. B. Admin-Skript). Eine Team-Verwaltungsoberfläche ist noch offen.

## 3. Datenbank

- Deny by default: alle Tabellenrechte für `anon`/`authenticated` entzogen, nur `select` + spaltengenaue `update`-Rechte.
- Zustandsänderungen über Funktionen mit festem `search_path = ''`: `staff_*` (security definer, prüfen `private.is_member/is_admin`), `channel_*`/`assistant_*`/`book_appointment`/`process_due_followups` (nur `service_role`).
- Hilfsfunktionen im nicht exponierten Schema `private`.
- Tests prüfen, dass keine Policy `using (true)` existiert und RLS auf jeder Tabelle aktiv ist.

## 4. Assistenz-Grenzen

- Werkzeuge: `get_studio_information`, `get_available_slots`, `select_slot`, `book_appointment`, `get_membership_status`, `get_membership_link`, `handoff_to_staff` – alle `strict` (zod), keine freien IDs, keine URLs, kein SQL.
- Kontext an das Modell: Systemregeln, Datum, letzte N Nachrichten **dieses** Gesprächs (Standard 12), Werkzeugergebnisse. Keine Telefonnummern, Namen anderer Kontakte oder Studiodaten außerhalb der Werkzeuge.
- Deterministisch (nie Modell): Abmeldung, Einwilligung in die Erinnerung, Gesundheitsangaben, Zuständigkeit (Status), KI-Hinweis, Link-Erzeugung, Buchungsbestätigung durch Datenbank.
- Fehler/Timeout/Limit → feste Antwort und Übergabe an das Team.

## 5. Logging

- Strukturierte Logs (eine JSON-Zeile je Ereignis, `src/server/log.ts`): keine Nachrichteninhalte, Namen, Telefonnummern, Adressen oder Schlüssel. Felder mit solchen Namen verwirft der Logger; Nummern, Adressen und lange Schlüssel in Fehlertexten macht er unkenntlich (`tests/unit/observability.test.ts`).
- Sentry (optional, `SENTRY_DSN`) erhält nur Ereignisname, Fehlerart und die bereinigte Meldung – keine Anfrage, keine Nutzer.
- Audit-Ereignisse enthalten Aktion, Objekt-ID, Akteur-Typ – keine Inhalte (getestet).

## 6. Webhooks & Kanäle (Chatwoot)

`POST /api/channels/chatwoot/<token>` (Agent-Bot-Webhook):
- Studio-Zuordnung ausschließlich über das zufällige Token in der URL (256 Bit, in der DB nur als SHA-256-Hash); unbekannt → 404.
- Optional HMAC-Prüfung (`X-Chatwoot-Signature` über `<timestamp>.<body>`, max. 5 Min. alt), sobald ein Webhook-Secret hinterlegt ist; sonst 401.
- Account-ID im Payload muss zur Verknüpfung passen (403); Deduplizierung über `inbound_events` (Chatwoot-Message-ID).
- Antwort sofort, Verarbeitung im Hintergrund (`after`); Größenlimit 512 KB; keine Inhalte in Logs.
- Bot-Token und Webhook-Secret AES-256-GCM-verschlüsselt (`APP_ENCRYPTION_KEY`), für Nutzer nicht lesbar (Spaltenrechte, getestet).
- Ausgehende Aufrufe nur mit dem Agent-Bot-Token des Studios (von Chatwoot auf Nachrichten, Status, Team, Labels beschränkt).
- Chatwoot-SSRF-Schutz bleibt in Produktion aktiv (`SAFE_FETCH_ALLOW_PRIVATE_NETWORK` nur lokal); der Bot ruft die öffentliche URL über Caddy auf.

## 7. Abhängigkeiten

- Exakt gepinnte Versionen, Lockfile, `pnpm` mit `minimumReleaseAge` (Ausnahmen nur für Sicherheitsupdates, in `pnpm-workspace.yaml` dokumentiert), `allowBuilds` explizit.
- Empfohlen: Dependabot/Renovate und `pnpm audit` in CI ergänzen.

## 8. Tests (Auszug)

| Bereich | Datei |
|---|---|
| RLS mit echten Nutzerrollen (anonym, Team, Inhaber·in, fremdes Studio, Rechteausweitung, `user_metadata`) | `tests/db/rls.test.ts` |
| Übernahme während Generierung, Werkzeuge nach Übernahme, Prompt Injection, Limits, Timeout | `tests/db/engine.test.ts` |
| Parallele Buchungen, Idempotenz, Arbeitszeit, fremde IDs | `tests/db/booking.test.ts` |
| Erinnerung: genau eine, Abmeldung/Abschluss stornieren, unbekannter Status | `tests/db/membership.test.ts` |
| Export/Anonymisierung nur Admin, Audit ohne Inhalte | `tests/db/privacy.test.ts` |
| Webhook-Signatur | `tests/unit/webhook-signature.test.ts` |

## 9. Stand der Härtung

Erledigt:
- [x] **Rate-Limits** über Redis (`REDIS_URL`): gelten über mehrere Instanzen und überleben Neustarts. Fällt Redis aus, zählt die Instanz selbst weiter – nie offen, nie blockierend (`tests/unit/rate-limit.test.ts`).
- [x] **Zwei-Faktor-Anmeldung** (TOTP über Supabase Auth) für alle Rollen, empfohlen für Inhaber·innen. Wer einen bestätigten Faktor hat, erreicht Betriebsdaten nur mit einer Sitzung, die ihn benutzt hat – durchgesetzt in der Datenbank (`private.session_ok()` in allen Zugehörigkeitsprüfungen), nicht nur in der Oberfläche (`tests/db/mfa.test.ts`). In Supabase Cloud muss TOTP im Projekt eingeschaltet sein (Standard: an).
- [x] **Geplante Jobs** über `/api/cron/tick` mit `CRON_SECRET` (Scheduler im Compose-Setup).
- [x] **Team-Verwaltung** mit Audit (`team.invited`, `team.joined`, `team.removed`); Datenschutzaktionen (`contact.exported`, `contact.anonymized`, `retention.applied`); Sicherheit (`security.mfa_enabled`, `security.mfa_disabled`); Kanäle, Tokens und Verbindungen.
- [x] **Webhooks** nur mit Signatur (Chatwoot: Token im Pfad + HMAC; Stripe: Signatur des Anbieters); Größenlimit und Deduplizierung.
- [x] **Monitoring** ohne personenbezogene Inhalte: strukturierte Logs, `/api/health` je Abhängigkeit, Sentry optional (Abschnitt 5).
- [x] **Abhängigkeiten:** `pnpm audit` ohne offenen Befund (Overrides in `pnpm-workspace.yaml`; ein Befund in `deepmerge` über das shadcn-CLI hat noch keine Korrektur und ist dort begründet ausgenommen).
- [x] **CSP mit Nonce** je Anfrage (`src/proxy.ts`, `src/lib/csp.ts`): Skripte nur mit Nonce (`'strict-dynamic'`), kein `'unsafe-inline'` für Skripte; `frame-ancestors 'none'`. Folge: alle Seiten werden dynamisch gerendert. Styles behalten `'unsafe-inline'` (Style-Attribute).
- [x] **HSTS** in der App (Production) und in Caddy.
- [x] **Verschlüsselte Zugangsdaten:** AES-256-GCM mit festem 16-Byte-Tag, kürzere Tags werden abgelehnt.
- [x] **Rate-Limits ohne Redis:** je Bereich eigener Speicher (eine IP-Flut verdrängt nie die Zähler je E-Mail), Verdrängung der ältesten nicht gesperrten Zähler; Hinweis im Log und unter `/api/health` (`warnings`), wenn im Echtbetrieb Redis fehlt.

Offen:
- [ ] Zwei-Faktor-Anmeldung für Inhaber·innen **erzwingen** (bisher freiwillig mit Empfehlung) – Entscheidung des Betreibers.
- [ ] Wiederherstellungscodes: Supabase Auth bietet keine; verliert jemand das Handy, entfernt der Betreiber den Faktor im Supabase-Dashboard (Authentication → Users).
- [ ] Penetrationstest / Security-Review vor Go-live.

### Supabase Auth im Dashboard (Pflicht vor dem Start)

`supabase/config.toml` gilt **nur lokal** – im Cloud-Projekt stehen diese Werte unter Authentication und müssen von
Hand gesetzt werden (Stand prüfen nach jedem neuen Projekt):

| Einstellung | Wert | Wo im Dashboard |
|---|---|---|
| Mindestlänge Passwort | **12** (die App prüft ebenfalls 12) | Authentication → Providers → Email |
| Leaked Password Protection (HaveIBeenPwned) | **an** – nur ab Tarif Pro verfügbar | Authentication → Providers → Email |
| E-Mail bestätigen | **an** | Authentication → Providers → Email |
| Site URL | Domain des Echtbetriebs (`https://app.<domain>`) | Authentication → URL Configuration |
| Redirect URLs | `https://app.<domain>/**` und die Demo (`https://tresen-ai.onrender.com/**`) | Authentication → URL Configuration |
| Eigener SMTP | Absender der Domain (nicht der Supabase-Testversand mit 2 Mails/Stunde) | Authentication → SMTP Settings |
| Vorlage „Reset Password“ | Betreff und Text aus `supabase/templates/recovery.html` – der Link lautet `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=recovery` | Authentication → Emails → Reset Password |
| Vorlage „Change Email Address“ | Betreff und Text aus `supabase/templates/email_change.html` – Link `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=email_change` | Authentication → Emails → Change Email Address |
| Secure email change | **an** (Supabase schickt an beide Adressen einen Link) | Authentication → Providers → Email |
| Redirect URL für „Passwort vergessen“ | `https://app.<domain>/auth/bestaetigen` (in der Liste der Redirect URLs enthalten) | Authentication → URL Configuration |
| Secure password change | **an** (Passwortänderung nur mit frischer Anmeldung – der Link zählt als solche) | Authentication → Providers → Email |
| MFA (TOTP) | **an** | Authentication → Multi-Factor |
| Rate Limits | Anmeldungen/Registrierungen je Stunde begrenzen | Authentication → Rate Limits |
| CAPTCHA (Supabase) | **aus** – siehe unten | Authentication → Attack Protection |

**Bot-Schutz (Turnstile):** Die App prüft das Turnstile-Token bei der Registrierung selbst auf dem Server
(`src/server/turnstile.ts`, `NEXT_PUBLIC_TURNSTILE_SITE_KEY` + `TURNSTILE_SECRET_KEY`). Die CAPTCHA-Option von
Supabase bleibt aus: Ein Token gilt nur einmal – würden App und Supabase es beide prüfen, schlüge die zweite Prüfung
immer fehl. Restrisiko: Wer den öffentlichen Supabase-Schlüssel kennt, kann die Registrierungs-Schnittstelle von
Supabase direkt aufrufen. Dagegen helfen die Rate Limits von Supabase und die Pflicht zur E-Mail-Bestätigung; ein
Konto ohne Betrieb sieht nichts.

**Passwort vergessen** (`/passwort-vergessen`, `src/server/auth/password-reset.ts`): Die Antwort ist immer gleich –
sie verrät nicht, ob es ein Konto gibt. Grenzen: je Adresse 3 und je Anschluss 10 Anfragen pro Stunde, Turnstile, wenn
eingerichtet. Der Link aus der E-Mail öffnet eine Seite mit Knopf; erst der Knopf löst ihn ein (POST) – sonst verbrauchen
Link-Scanner von Mailprogrammen (z. B. Outlook Safe Links) den einmaligen Link beim Vorabruf. Danach: neues Passwort mit
mindestens 12 Zeichen, andere Sitzungen werden abgemeldet; mit Zwei-Faktor-Anmeldung fragt die App erst den Code ab.
Gesperrt in der öffentlichen Demo; der Echtbetrieb schickt nie etwas an fiktive Demo-Adressen. Die Supabase-Vorlage
muss den Link mit `token_hash` enthalten (Tabelle oben) – die Standardvorlage `{{ .ConfirmationURL }}` löst den Link
schon beim Aufruf ein.

**Eigenes Konto (Einstellungen → Dein Konto):** Passwort und E-Mail ändern nur mit dem aktuellen Passwort (geprüft
über einen eigenen, flüchtigen Client; die Prüf-Sitzung wird sofort beendet). `/passwort/neu` nimmt nur die Sitzung aus
dem Link der E-Mail an (Token-Angabe `amr` = `otp`/`recovery`, höchstens 15 Minuten alt) – wer bloß angemeldet ist,
ändert das Passwort in den Einstellungen. **E-Mail ändern:** Supabase übernimmt die neue Adresse bei Links mit
`token_hash` schon beim ersten bestätigten Link, obwohl es an beide Adressen schreibt. Die App löst deshalb erst ein,
wenn beide Links geöffnet wurden (`confirm_email_change_step` erkennt am gespeicherten Hash, zu welcher Adresse ein Link
gehört). Restrisiko: Wer eine gültige Sitzung (Token) und das neue Postfach hat, könnte die Auth-Schnittstelle von
Supabase direkt aufrufen. Die Sitzungs-Cookies sind httpOnly, und die App selbst verlangt das aktuelle Passwort.

**Öffentliche Demo:** Vor jedem Zugang mit einem Klick stellt die App die E-Mail-Adressen der Demo-Konten wieder her
und entfernt zweite Faktoren – Änderungen über die Auth-Schnittstelle von Supabase an der App vorbei wirken so höchstens
bis zum nächsten Zugang.

**Client-Adresse:** Rate-Limits je IP nutzen nur die Kopfzeile des eigenen Proxys (`TRUSTED_PROXY_HEADER`,
`src/server/client-ip.ts`): Hetzner/Caddy `x-real-ip`, Cloudflare davor `cf-connecting-ip`, Render `x-forwarded-for`
(letzter Eintrag). Vom Browser vorangestellte Werte zählen nie.

### Schlüssel wechseln (Rotation)

| Schlüssel | Wo | Vorgehen |
|---|---|---|
| `SUPABASE_SECRET_KEY` | Supabase → API Keys | neuen Schlüssel anlegen, in `deploy/app.env` eintragen, App neu starten, alten löschen |
| `APP_ENCRYPTION_KEY` | `deploy/app.env` | **nicht einfach ersetzen**: Damit sind Zugangsdaten der Verbindungen verschlüsselt. Erst Verbindungen trennen, Schlüssel wechseln, neu verbinden |
| `CRON_SECRET` | `deploy/.env` und `deploy/app.env` | in beiden Dateien ersetzen, App und Scheduler neu starten |
| Chatwoot-Webhook je Betrieb | Einstellungen → Erweitert | „Webhook erneuern“ – die alte Adresse gilt sofort nicht mehr |
| Modell-, Stripe-, Meta-, SMTP-Schlüssel | beim Anbieter | neuen Schlüssel erzeugen, eintragen, neu starten, alten widerrufen |

## 10. Meldung von Sicherheitslücken

Bitte nicht öffentlich melden, sondern direkt an die verantwortliche Person des Projekts.

## Zugangsdaten externer Anbindungen

- Tokens und Schlüssel je Betrieb liegen ausschließlich verschlüsselt in `connections.secret_ciphertext` (AES-256-GCM, Schlüssel nur in `APP_ENCRYPTION_KEY`). Die Spalte ist für keine API-Rolle freigegeben; Inhaber·in und Admin sehen nur Status, Kontobezeichnung und letzte Synchronisierung.
- Geschrieben wird nur vom Server (Service-Rolle). „Trennen“ löscht die Zugangsdaten sofort; Verbinden und Trennen stehen im Audit-Log (ohne Geheimnisse).
- Fehler externer Dienste werden als feste Sätze gespeichert – nie mit Antwortinhalten des Anbieters, die Personendaten enthalten könnten.
- Geht `APP_ENCRYPTION_KEY` verloren, müssen alle Anbindungen neu verbunden werden; der Schlüssel gehört in den Passwort-Manager (HANDOFF).
