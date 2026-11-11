# Telefonie – Architektur-Notiz (nicht umgesetzt)

> Stand: Es gibt **nur** die Schnittstelle `src/server/telephony/types.ts`. Sie wird nirgends importiert; zur Laufzeit
> existiert kein Telefon-Code. Diese Notiz hält fest, wie Telefonie später angeschlossen würde und was vorher zu entscheiden ist.

## Idee

Ein Anruf ist ein weiterer Kanal neben WhatsApp, Instagram, Messenger und Website-Chat. Ein Sprachdienst übernimmt
Spracherkennung und Sprachausgabe; bei Tresen kommt **Text** an und geht **Text** zurück. Vorgesehen ist
Twilio ConversationRelay: Twilio hält den Anruf, streamt erkannte Sätze über einen WebSocket an uns und liest unsere Antworten vor.

```
Anruferin ──► Telefonnummer des Betriebs (Twilio)
                 │  ConversationRelay: Sprache ⇄ Text
                 ▼
        WebSocket /api/voice/<token>            (neu, später)
                 │  Signatur prüfen · Nummer → Betrieb · Anruf → Gespräch (Kanal „phone“)
                 ▼
        Assistenz-Engine (unverändert)  ──►  Werkzeuge src/tools (unverändert)
                 │                            Wissen, freie Zeiten, Buchung, Anfrage, Übergabe
                 ▼
        Antworttext ──► Twilio liest vor · Übergabe = Weiterleitung an die Nummer des Betriebs
```

Externe Sprach-Agenten könnten alternativ dieselben Werkzeuge über den bestehenden MCP-Endpunkt `/api/mcp` nutzen
(Token je Betrieb) – ohne eigenen Telefon-Code bei uns. Das ist der kürzeste Weg für einen ersten Versuch.

## Was unverändert gilt

- **Ein Tool-Layer:** keine eigenen Telefon-Werkzeuge. Buchung, Anfrage und Übergabe laufen über dieselben Funktionen und Serverprüfungen.
- **KI-Offenlegung** in der ersten Ansage, deterministisch vom Server („Hallo, hier ist Tresa, die digitale Assistenz (KI) von …“).
- **Abmeldung und Gesundheitsangaben** werden serverseitig erkannt, nie vom Modell.
- **Antworten nur aus hinterlegtem Wissen**; sonst Übergabe – am Telefon als Weiterleitung oder Rückrufangebot mit ehrlicher Erwartung.
- **Mandantentrennung:** Der Betrieb ergibt sich aus der angerufenen Nummer bzw. dem Token in der URL, nie aus dem Gesagten.

## Was am Telefon anders ist (vor der Umsetzung zu lösen)

| Thema | Folge |
|---|---|
| Antwortzeit | Pausen über etwa eine Sekunde wirken abgebrochen → kurze Zwischensätze („Einen Moment, ich schaue nach“), strenges Zeitlimit, Streaming der Antwort |
| Unterbrechungen | Die Anruferin redet dazwischen → laufende Ausgabe abbrechen, neuen Beitrag verarbeiten |
| Erkennungsfehler | Namen, Uhrzeiten, Daten rückbestätigen („Freitag, der 13., um 17 Uhr – richtig?“), bevor gebucht wird |
| Auswahl | Keine Listen mit Nummern; höchstens zwei Vorschläge je Ansage |
| Aufzeichnung | Keine Tonaufnahme; gespeichert wird nur der Text des Gesprächs wie im Chat. Abweichungen brauchen eine eigene Rechtsgrundlage |
| Kosten | Minutenpreise des Anbieters zusätzlich zum Modell → eigenes Budget-Merkmal und Anzeige unter „Ersparnis“ |
| Notfälle | Kein Notruf-Ersatz: bei entsprechenden Stichworten sofort an einen Menschen bzw. klarer Hinweis |

## Entscheidungen vor einer Umsetzung

1. Eigener Telefon-Kanal (ConversationRelay) oder zuerst nur MCP für externe Sprach-Agenten?
2. Rufnummern: je Betrieb eine neue Nummer oder Rufumleitung der bestehenden Nummer bei Besetzt/außerhalb der Zeiten?
3. Rechtlich: Hinweis auf die KI und auf die Verarbeitung zu Beginn des Anrufs, AVV mit dem Sprachdienst, Speicherdauer der Transkripte.
4. Preis: Telefonie als Zusatz zum Tarif oder im Pro-Tarif enthalten?

## Aufwand (grobe Schätzung)

Adapter, WebSocket-Route, Kanal „phone“, Rückbestätigungen im Prompt, Kostenanzeige, Tests gegen aufgezeichnete Sitzungen:
etwa zwei bis drei Wochen – nach den Entscheidungen oben.
