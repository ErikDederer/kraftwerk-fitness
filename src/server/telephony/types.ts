/**
 * Telefonie – nur die Schnittstelle (Aufgabe 47). Es gibt bewusst keine Implementierung und keinen Code-Pfad
 * zur Laufzeit: Diese Datei wird nirgends importiert. Sie hält fest, wie ein Telefon-Kanal an die bestehende
 * Assistenz angeschlossen würde – Architektur und offene Entscheidungen stehen in docs/TELEPHONY.md.
 *
 * Leitidee: Ein Anruf ist ein weiterer Kanal. Der Anbieter (z. B. Twilio ConversationRelay) übernimmt
 * Spracherkennung und Sprachausgabe; bei uns kommt Text an und Text geht zurück. Dieselben Werkzeuge
 * (`src/tools`) und dieselben Serverregeln (KI-Offenlegung, Abmeldung, Gesundheit, Übergabe) gelten unverändert.
 */

/** Ein eingehender Anruf, dem Betrieb über die angerufene Nummer zugeordnet (nie über Angaben der Anruferin). */
export type InboundCall = {
  /** Kennung des Anrufs beim Anbieter – dient der Deduplizierung wie `externalId` bei Nachrichten */
  callId: string;
  /** Angerufene Nummer des Betriebs (E.164) → bestimmt den Betrieb */
  to: string;
  /** Nummer der Anruferin (E.164), falls übermittelt → Kontakt finden oder anlegen */
  from: string | null;
};

/** Ein erkannter Gesprächsbeitrag der Anruferin (bereits Text). */
export type CallerUtterance = { callId: string; text: string; /** false = Zwischenstand der Erkennung, wird ignoriert */ final: boolean };

export type CallAction =
  /** Text vorlesen lassen */
  | { type: "say"; text: string }
  /** An einen Menschen weiterleiten (Übergabe ans Team) – Zielnummer aus den Einstellungen des Betriebs */
  | { type: "transfer"; to: string; announce: string }
  /** Auflegen, z. B. nach Verabschiedung oder außerhalb der Zeiten mit Hinweis */
  | { type: "hangup"; text?: string };

/**
 * Was ein Telefonie-Anbieter leisten muss. Umsetzung später als Adapter (wie die Modelladapter):
 * - `verifyRequest` prüft die Signatur des Anbieters über den rohen Körper (Pflicht, wie bei allen Webhooks).
 * - `greeting` liefert die erste Ansage – mit KI-Offenlegung, deterministisch vom Server.
 * - `onUtterance` reicht den Text an dieselbe Engine wie Chat-Nachrichten und übersetzt deren Ergebnis.
 */
export interface TelephonyProvider {
  readonly name: string;
  verifyRequest(rawBody: string, headers: Headers, url: string): boolean;
  greeting(call: InboundCall): Promise<CallAction>;
  onUtterance(utterance: CallerUtterance): Promise<CallAction[]>;
  onCallEnded(callId: string, reason: "completed" | "caller_hangup" | "failed"): Promise<void>;
}
