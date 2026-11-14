# Testumgebung (Staging)

Zweck: alles mit echten Anbindungen im **Testmodus** durchspielen, bevor ein Betrieb live geht – Zahlungen mit
Stripe-Testschlüsseln, WhatsApp mit einer Testnummer, E-Mails an eigene Adressen. Die Testumgebung ist eine zweite,
vollständige Installation (eigener Server oder zweites Compose-Projekt, eigenes Supabase-Projekt).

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
