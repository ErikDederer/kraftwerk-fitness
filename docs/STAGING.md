# Testumgebung (Staging)

Zweck: alles mit echten Anbindungen im **Testmodus** durchspielen, bevor ein Betrieb live geht – Zahlungen mit
Stripe-Testschlüsseln, WhatsApp mit einer Testnummer, E-Mails an eigene Adressen. Die Testumgebung ist eine zweite,
vollständige Installation (eigener Server oder zweites Compose-Projekt, eigenes Supabase-Projekt).

## Aktueller Aufbau: ein Supabase-Projekt, zwei Instanzen der App

Solange es keinen zahlenden Betrieb gibt, teilen sich öffentliche Demo und Echtbetrieb **ein** Supabase-Projekt
(Frankfurt, Free – ein zweites Projekt erlaubt der kostenlose Tarif nicht). Getrennt wird in der App:

| | Demo-Instanz (Render) | Echtbetrieb (Hetzner) |
|---|---|---|
| `APP_MODE` | `demo` | `connected` |
| `PUBLIC_DEMO` | `true` (Knopf „Demo ansehen“, Registrierung und neue Betriebe gesperrt) | leer |
| `DEMO_ALLOW_PRODUCTION` | `true` | leer |
| `ASSISTANT_PROVIDER` | `mock` | `anthropic` (nach Freigabe) |
| `APP_BASE_URL` | `https://tresen-ai.onrender.com` | `https://app.<domain>` |
| `SEED_STAFF_PASSWORD` | gesetzt (Reset stellt es wieder her) | leer |
| `TRUSTED_PROXY_HEADER` | `x-forwarded-for` – Prüfung: `/api/health` zeigt in der Demo `client_ip` (Kopfzeile, erkannt ja/nein, Anzahl Einträge; nie die Adresse) | `x-real-ip` (Caddy) |
| Stripe, Meta, SMTP, Kalender, `REDIS_URL` | leer | gesetzt |
| Supabase-Werte, `APP_ENCRYPTION_KEY` | dieselben wie im Echtbetrieb | dieselben |
| `CRON_SECRET` | eigener Wert | eigener Wert |

**Was die App garantiert (getestet in `tests/db/demo-isolation.test.ts`):**
- Demo-Betriebe tragen `businesses.is_demo = true` (feste Kennungen; der Reset setzt es immer). Neue Betriebe sind
  echte Betriebe – außer sie entstehen auf einer Demo-Instanz.
- Planer und jeder Versand (Erinnerungen, Warteliste, Bewertungen, Leads, Kampagnen, Outbox, Stripe, E-Mails,
  Kalender, Meta, Anzahlungen): Der Echtbetrieb überspringt Demo-Betriebe, die Demo-Instanz bearbeitet nur sie. Ist
  der Bereich nicht bestimmbar, läuft im Takt gar kein Job.
- Anmeldung: Demo-Konten (`@studio-….test` oder nur Demo-Mitgliedschaften) kommen nicht in den Echtbetrieb, echte
  Konten nicht in die Demo. Jede Instanz zeigt nur ihre Art von Betrieben.
- Der Demo-Reset (stündlich beim Zugang bzw. per Knopf) löscht und schreibt nur Zeilen der Demo-Betriebe und
  -Konten; ein echter Betrieb bleibt Zeile für Zeile gleich.
- **pg_cron** im Projekt ruft nur `/api/health` der Demo auf (Wachhalten auf Render). Der Planer läuft je Instanz über
  ihren eigenen Scheduler bzw. Cron mit ihrem eigenen `CRON_SECRET`.

**Supabase Auth (gilt für beide Instanzen):** Site URL = Domain des Echtbetriebs; Redirect URLs = beide Domains
(`https://app.<domain>/**`, `https://tresen-ai.onrender.com/**`). Weitere Einstellungen: `docs/SECURITY.md`.
Weil es nur ein Projekt gibt, gilt auch nur eine Vorlage „Reset Password“: Der Link darin geht an `{{ .RedirectTo }}`,
also an die Instanz, die ihn angefordert hat. „Passwort vergessen“ gibt es nur im Echtbetrieb – die öffentliche Demo
verschickt keine E-Mails.

**Wann ein eigenes Projekt bzw. Supabase Pro:** spätestens mit dem **ersten zahlenden Betrieb**. Gründe: Der Free-Tarif
hat keine automatischen Sicherungen und keine Wiederherstellung zu einem Zeitpunkt, pausiert Projekte bei Inaktivität
und ist für Auftragsverarbeitung (AVV) nicht vorgesehen. Umzug: Echtbetrieb auf ein neues Pro-Projekt (Migrationen mit
`supabase db push`, Daten der echten Betriebe mit `scripts/backup-app-db.sh`/`restore-app-db.sh`), die Demo bleibt
auf dem kostenlosen Projekt.

## Was `APP_STAGE=staging` bewirkt

| Wirkung | Wo |
|---|---|
| Suchmaschinen sind ausgesperrt (`robots.txt`: alles verboten) | `src/app/robots.ts` |
| Blauer Hinweis „Testumgebung“ in der App | `StagingBanner` |
| Live-Zahlungsschlüssel (`sk_live_`, `rk_live_`) werden beim Start abgelehnt | `src/server/config.ts` |
| Die Adresse muss als Test erkennbar sein (`staging.`, `test.`, `preview.` …) | `src/server/config.ts` |

Alles andere verhält sich wie im echten Betrieb (`APP_MODE=connected`) – genau das ist der Sinn.

## Einrichten (einmalig, rund 1 Stunde)

1. **Supabase:** zweites Projekt in der EU anlegen, Migrationen einspielen (`supabase db push`). Keine Daten aus dem echten Betrieb kopieren.
2. **Server:** `deploy/` wie im echten Betrieb, mit eigenen Domains (`staging.…`, `inbox-staging.…`) und eigenen Secrets in `deploy/.env`.
3. **`deploy/app.env`:** wie im echten Betrieb, zusätzlich `APP_STAGE=staging`; Stripe: Sandbox-Schlüssel und Webhook-Secret der Sandbox; Meta: Test-App mit Testnummer; SMTP: eigenes Postfach.
4. **Starten:** `docker compose up -d` – die App startet nicht, wenn ein Live-Zahlungsschlüssel eingetragen ist.

## Checkliste (jede Veröffentlichung, rund 20 Minuten)

### Automatisch geprüft

```bash
scripts/staging-check.sh https://staging.deine-domain.de
```

Prüft von außen: Healthcheck (`ok`, Datenbank erreichbar, keine Details), `robots.txt` sperrt alles, Anmelde- und
Startseite laden, App ohne Anmeldung geschützt, Scheduler und MCP nur mit Secret/Token, Sicherheits-Kopfzeilen
(CSP, Einbetten verboten, HSTS).

### Von Hand (in dieser Reihenfolge)

- [ ] Registrieren als neuer Betrieb (Friseur): Branche wählen → Fragebogen → Testchat bucht einen Termin.
- [ ] Bezahlen mit Stripe-Testkarte `4242 4242 4242 4242`; Tarif erscheint unter Einstellungen → Tarif & Budget.
- [ ] WhatsApp-Testnummer verbinden; eine Nachricht vom eigenen Handy → Antwort der Assistentin → Termin buchen.
- [ ] „Ich möchte mit einem Menschen sprechen“ → Übergabe erscheint in der Team-Inbox, Antwort des Teams kommt an.
- [ ] „Stopp“ → Bestätigung; danach kommt keine Erinnerung.
- [ ] Erinnerung: Termin für morgen buchen, Scheduler laufen lassen (`/api/cron/tick`) → eine Erinnerung im Chat.
- [ ] Kalender verbinden (Google oder Microsoft) → neue Buchung erscheint im Kalender, ein Termin dort blockiert die Zeit.
- [ ] E-Mail: Anfrage in einem Betrieb ohne Kalender → Mail an Inhaber·in kommt an.
- [ ] Zwei-Faktor-Anmeldung einschalten, abmelden, anmelden → Code wird verlangt.
- [ ] Datenauskunft und Löschen eines Testkontakts.
- [ ] Sicherung: `scripts/backup-app-db.sh` gegen die Staging-Datenbank, Probe-Wiederherstellung in ein leeres Projekt (`scripts/restore-app-db.sh`).

Erst wenn alle Punkte abgehakt sind, wird dieselbe Version im echten Betrieb ausgerollt.
