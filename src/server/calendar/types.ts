import "server-only";

/**
 * Kalender-Anbindung (Google Calendar, Microsoft 365). Zwei Richtungen:
 * - lesen: belegte Zeiten aus dem Kalender blockieren Vorschläge der Assistentin
 * - schreiben: Buchungen aus Tresen erscheinen im Kalender (und verschwinden bei Absage)
 * Jeder Anbieter implementiert diese Schnittstelle nach seiner offiziellen API-Doku; alle Aufrufe laufen über
 * den gemeinsamen HTTP-Client (Zeitlimit, Backoff, Fehlerarten).
 */

export type CalendarProviderKey = "google_calendar" | "microsoft_calendar";

/** Gespeicherte Zugangsdaten (verschlüsselt in connections.secret_ciphertext). */
export type CalendarTokens = {
  accessToken: string;
  /** Fehlt nur, wenn der Anbieter keinen ausgegeben hat – dann ist nach Ablauf eine neue Verbindung nötig */
  refreshToken?: string;
  /** Ablauf des Access-Tokens (ISO) */
  expiresAt: string;
};

export type BusyInterval = { start: Date; end: Date };

export type CalendarEventInput = {
  /** Buchungs-ID – dient als Idempotenzschlüssel beim Anbieter */
  bookingId: string;
  summary: string;
  description: string;
  start: Date;
  end: Date;
};

export interface CalendarProvider {
  readonly key: CalendarProviderKey;
  /** Adresse der Zustimmungsseite des Anbieters */
  authorizationUrl(input: { state: string; redirectUri: string }): string;
  exchangeCode(input: { code: string; redirectUri: string }): Promise<CalendarTokens>;
  /** Neues Access-Token; gibt die vollständigen neuen Zugangsdaten zurück (Refresh-Token kann rotieren) */
  refresh(tokens: CalendarTokens): Promise<CalendarTokens>;
  /** Zugriff beim Anbieter widerrufen (soweit der Anbieter das anbietet) */
  revoke(tokens: CalendarTokens): Promise<void>;
  listBusy(accessToken: string, from: Date, to: Date): Promise<BusyInterval[]>;
  /** Legt den Termin an und liefert seine ID; wiederholte Aufrufe mit derselben Buchung legen nichts doppelt an */
  createEvent(accessToken: string, event: CalendarEventInput): Promise<string>;
  /** Entfernt den Termin; ein bereits gelöschter Termin gilt als Erfolg */
  deleteEvent(accessToken: string, eventId: string): Promise<void>;
}

export type OAuthClient = { clientId: string; clientSecret: string };

/** Ablaufzeitpunkt aus `expires_in` (Sekunden), mit 60 s Sicherheitsabstand. */
export function expiryFrom(expiresInSeconds: number | undefined, now = new Date()): string {
  const seconds = Number.isFinite(expiresInSeconds) && expiresInSeconds ? Number(expiresInSeconds) : 3600;
  return new Date(now.getTime() + Math.max(0, seconds - 60) * 1000).toISOString();
}
