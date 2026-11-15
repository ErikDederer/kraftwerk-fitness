# Branchensoftware – Stand und Vertrag der Anbindungen

Tresen führt Termine, Aufenthalte und Kontakte hinter zwei Schnittstellen: `SchedulingProvider`
(`src/server/scheduling/provider.ts`) und `CrmProvider` (`src/server/crm/types.ts`). Die Assistentin, die Werkzeuge
und die Oberfläche kennen nur diese Schnittstellen – eine Branchensoftware anzubinden heißt, sie zu implementieren.

## Stand

| Software | Branchen | Stand | Was heute gilt |
|---|---|---|---|
| **Tresen-Kalender** (Supabase) | alle mit Kalender | ✅ umgesetzt, führend | Buchung atomar mit Überschneidungsschutz und Idempotenz |
| **Google Kalender / Microsoft 365** | alle mit Kalender | ✅ umgesetzt (Aufgabe 44) | Zwei-Wege-Abgleich der Belegung, iCal-Abo |
| **Magicline** | Fitness | ◐ Client für Anmeldestatus vorhanden (`src/server/crm/magicline.ts`), Termine nicht | Zugang über `MAGICLINE_*` (HANDOFF); Kurs-/Terminbuchung offen |
| **Termine (Beauty & Wellness):** Shore, Treatwell Connect, Planity, Phorest, Fresha, TIMIFY | Friseur, Kosmetik, Nägel, Massage, Hundesalon, Tattoo (TIMIFY auch Fotostudio, Nachhilfe, Fahrschule, Werkstatt) | ○ vorbereitet | externer Buchungslink |
| **Aufenthalte:** Beds24, Apaleo, Mews, Cloudbeds, Smoobu, Lodgify | Hotel, Pension, Motel, Ferienwohnung, Camping | ○ vorbereitet | externer Buchungslink bzw. Tresen-Belegungsplan |
| **Tische:** resmio, Quandoo, OpenTable, TheFork | Restaurant, Café, Bar | ○ vorbereitet | externer Buchungslink bzw. Tresen-Kalender |
| **Mitglieder und Kurse:** Mindbody, Eversports, Virtuagym (und Magicline, siehe oben) | Fitness, Personal Training, Kurse | ○ vorbereitet | externer Buchungslink bzw. Tresen-Kalender |
| **Aufträge:** HERO Software | Handwerk, Reinigung | ○ vorbereitet | Anfragen in Tresen, E-Mail an das Team |

Das Verzeichnis steht in `src/server/branch-software/catalog.ts` (ein Eintrag je Anbieter: Art, Branchen, ob es
öffentliche Entwickler-Doku gibt), der Vertrag einer Anbindung in `src/server/branch-software/adapter.ts`.

„Vorbereitet“ heißt: Der Anbieter steht im Verzeichnis der Verbindungen (`src/server/connectors/registry.ts`), ist
der passenden Branche zugeordnet und erscheint unter Einstellungen → Verbindungen als „Bald verfügbar“ mit dem
Hinweis auf den Buchungslink. **Es gibt keinen Client und keinen stillen Ersatz.** Die Clients sind bewusst nicht
auf Verdacht geschrieben: Ohne Zugang zur aktuellen Dokumentation und einem Testkonto wären Endpunkte und Felder
geraten – und eine geratene Buchungsschnittstelle ist schlimmer als keine.

## Warum der Buchungslink bis dahin reicht

Mit eingetragenem Buchungslink (Assistentin → Verhalten) beantwortet die Assistentin Fragen aus dem Wissen und
schickt für Buchungen den Link der eigenen Software. Sie nennt dann keine freien Zeiten und bestätigt nichts – es
kann also keine Doppelbuchung entstehen. Das ist für Betriebe mit vorhandener Software der sichere Startpunkt.

## Was eine Anbindung liefern muss (Definition of Ready)

1. **Schnittstelle:** `getService`, `getResources`, `getBookingLeadMinutes`, `getAvailability`, `book` (und
   `bookStay` für Aufenthalte). `book` muss atomar sein und einen Idempotenzschlüssel annehmen oder nachbilden;
   Ergebnisarten wie im Tresen-Kalender (`booked`, `conflict`, `too_soon`, `outside_hours` …).
2. **Client** über `connectorFetch` (`src/server/connectors/http.ts`): Timeout, Wiederholung mit Backoff,
   `Retry-After`, Fehlerarten; anbieterspezifische Fehler über `inspectError`.
3. **Vertragstests** gegen Beispielantworten aus der Doku des Anbieters (`tests/fixtures/<anbieter>/`), inklusive
   abgelaufenem Zugang, Rate-Limit und Konflikt bei der Buchung.
4. **Zugangsdaten** je Betrieb verschlüsselt in `connections` (`saveConnection`), Prüfung beim Verbinden, Status
   und letzter Fehler in der Karte „Verbindungen“.
5. **Kein stiller Ersatz:** Ist die Software nicht erreichbar, bucht die Assistentin nicht im Tresen-Kalender,
   sondern übergibt an das Team.
6. **HANDOFF-Eintrag:** welche Zugangsdaten, woher, welche Berechtigungen.

## Was je Anbieter vor der Umsetzung zu klären ist

| Anbieter | Zu klären (mit dem Anbieter bzw. in dessen Doku) |
|---|---|
| Shore | Gibt es eine für Dritte freigegebene Schnittstelle für Verfügbarkeit und Buchung? Partnervertrag nötig? |
| Beds24 | Zugang über Token je Unterkunft; Felder für Verfügbarkeit je Einheit und das Anlegen einer Buchung; Limits |
| Apaleo | OAuth-Anwendung registrieren; Bereiche für Verfügbarkeit und Reservierungen; Testumgebung |
| resmio | Freigabe der Schnittstelle für Reservierungen; Kennung des Restaurants; Limits |
| Quandoo | Partnerzugang (Agent) und Händlerkennung; Verfügbarkeit je Personenzahl; Bestätigungsweg |
| Magicline | Freigabe für Probetraining-/Kurstermine über die offene Schnittstelle; Zuordnung der Leistungen |

Reihenfolge nach Nachfrage im Pilot entscheiden – jeder Anbieter ist eine eigene Aufgabe von etwa zwei bis vier
Tagen, sobald Doku und Testkonto vorliegen.
