# Technische und organisatorische Maßnahmen (TOMs)

> **ENTWURF – rechtlich prüfen.** Stand: [DATUM]. Anlage zum [Vertrag zur Auftragsverarbeitung](/avv) nach Art. 32 DSGVO.

## 1. Vertraulichkeit

- **Zutritt:** Rechenzentren der Anbieter in der EU mit Zertifizierung nach ISO 27001 bzw. SOC 2 (siehe [Unterauftragsverarbeiter](/subprozessoren)); eigene Büroräume haben keine Server.
- **Zugang:** Anmeldung mit Passwort (mindestens 12 Zeichen) und optionaler Zwei-Faktor-Anmeldung; Begrenzung von Anmeldeversuchen; Bot-Schutz bei Registrierung.
- **Zugriff:** Rollen (Inhaber·in, Admin, Team) und Zeilenrechte in der Datenbank (Row Level Security) trennen Betriebe strikt voneinander; Zwei-Faktor-Anmeldung für alle Rollen verfügbar; Zugänge zur Infrastruktur nur für benannte Personen mit Zwei-Faktor-Anmeldung [prüfen].
- **Trennung:** Jeder Datensatz gehört genau einem Betrieb; Demo- und Echtdaten sind getrennt gekennzeichnet.
- **Verschlüsselung:** TLS für alle Verbindungen, HSTS; Zugangsdaten zu Kanälen zusätzlich mit AES-256-GCM verschlüsselt; Datenbank im Ruhezustand verschlüsselt.

## 2. Integrität

- **Weitergabe:** nur verschlüsselt; Webhooks werden per Signatur geprüft.
- **Eingabekontrolle:** Audit-Einträge für sicherheitsrelevante Änderungen (Rollen, Export, Löschung, Kanalverbindungen).

## 3. Verfügbarkeit und Belastbarkeit

- tägliche Datenbanksicherungen beim Anbieter; Test der Wiederherstellung [Intervall festlegen];
- Überwachung von Verfügbarkeit und Fehlern; Rate-Limits gegen Überlastung;
- feste Budgetgrenzen für KI und WhatsApp, Antworten an Kund·innen laufen trotzdem weiter.

## 4. Verfahren zur regelmäßigen Überprüfung

- Prüfung der Abhängigkeiten auf Sicherheitslücken bei jeder Änderung; automatische Tests vor jeder Auslieferung;
- Geheimnisse liegen nie im Quellcode (automatische Prüfung vor jedem Commit);
- Datenschutz durch Voreinstellung: Werbung nur mit Einwilligung, Abmeldung mit einem Wort, Export und Löschung je Kontakt;
- Überprüfung dieser Maßnahmen mindestens jährlich, verantwortlich: [VERANTWORTLICH_TOMS].
