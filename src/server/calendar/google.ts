import "server-only";
import { ConnectorError, connectorFetch } from "@/server/connectors/http";
import { expiryFrom, type CalendarProvider, type CalendarTokens, type OAuthClient } from "./types";

/**
 * Google Calendar (API v3) – nach der offiziellen Doku:
 * - OAuth 2.0 Web-Server-Flow: https://accounts.google.com/o/oauth2/v2/auth, Token https://oauth2.googleapis.com/token
 *   (access_type=offline + prompt=consent → Refresh-Token), Widerruf https://oauth2.googleapis.com/revoke
 * - freeBusy.query: POST /calendar/v3/freeBusy → calendars.<id>.busy[] (start inklusiv, end exklusiv)
 * - events.insert/delete auf dem Kalender „primary“
 * Scopes bewusst eng: Verfügbarkeit lesen + Termine in eigenen Kalendern verwalten – kein Vollzugriff auf Kalender.
 */
const PROVIDER = "google_calendar";
export const GOOGLE_SCOPES = ["https://www.googleapis.com/auth/calendar.freebusy", "https://www.googleapis.com/auth/calendar.events.owned"];
const API = "https://www.googleapis.com/calendar/v3";

type TokenResponse = { access_token?: string; expires_in?: number; refresh_token?: string };
type FreeBusyResponse = { calendars?: Record<string, { busy?: { start: string; end: string }[]; errors?: { domain: string; reason: string }[] }> };

/** Google verlangt für selbst vergebene Termin-IDs nur a–v und 0–9: eine UUID ohne Bindestriche erfüllt das. */
export const googleEventId = (bookingId: string) => bookingId.replace(/-/g, "").toLowerCase();

/**
 * Laut Fehler-Leitfaden der Calendar API kommen Rate-Limits als 403 ODER 429 mit Grund „rateLimitExceeded“ bzw.
 * „userRateLimitExceeded“ (→ Backoff); „quotaExceeded“ ist ebenfalls kein Berechtigungsproblem.
 */
function googleErrorKind(status: number, body: unknown) {
  if (status !== 403) return undefined;
  const reasons = ((body as { error?: { errors?: { reason?: string }[] } } | undefined)?.error?.errors ?? []).map((e) => e.reason);
  return reasons.some((r) => r === "rateLimitExceeded" || r === "userRateLimitExceeded" || r === "quotaExceeded") ? ("rate_limit" as const) : undefined;
}

export function createGoogleCalendar(client: OAuthClient, opts: { fetch?: typeof fetch; sleep?: (ms: number) => Promise<void> } = {}): CalendarProvider {
  const call = <T>(req: Parameters<typeof connectorFetch>[0]) => connectorFetch<T>({ inspectError: googleErrorKind, ...req, fetch: opts.fetch, sleep: opts.sleep });
  const auth = (accessToken: string) => ({ authorization: `Bearer ${accessToken}` });

  const token = async (form: Record<string, string>, previous?: CalendarTokens): Promise<CalendarTokens> => {
    let r: TokenResponse;
    try {
      // Token-Anfragen nicht wiederholen: ein Autorisierungscode ist nur einmal gültig
      r = await call<TokenResponse>({ provider: PROVIDER, url: "https://oauth2.googleapis.com/token", method: "POST", form: { client_id: client.clientId, client_secret: client.clientSecret, ...form }, retries: 0 });
    } catch (e) {
      // invalid_grant (abgelaufen/widerrufen) kommt als 4xx → als Anmeldefehler behandeln: neu verbinden
      if (e instanceof ConnectorError && e.kind === "client") throw new ConnectorError("auth", PROVIDER, e.status);
      throw e;
    }
    if (!r?.access_token) throw new ConnectorError("invalid_response", PROVIDER);
    // Beim Erneuern liefert Google kein neues Refresh-Token → das bisherige behalten
    return { accessToken: r.access_token, refreshToken: r.refresh_token ?? previous?.refreshToken, expiresAt: expiryFrom(r.expires_in) };
  };

  return {
    key: "google_calendar",
    authorizationUrl({ state, redirectUri }) {
      const q = new URLSearchParams({
        client_id: client.clientId,
        redirect_uri: redirectUri,
        response_type: "code",
        scope: GOOGLE_SCOPES.join(" "),
        access_type: "offline",
        // erzwingt ein Refresh-Token auch bei erneuter Verbindung
        prompt: "consent",
        include_granted_scopes: "true",
        state,
      });
      return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
    },
    exchangeCode: ({ code, redirectUri }) => token({ code, redirect_uri: redirectUri, grant_type: "authorization_code" }),
    async refresh(tokens) {
      if (!tokens.refreshToken) throw new ConnectorError("auth", PROVIDER);
      return token({ refresh_token: tokens.refreshToken, grant_type: "refresh_token" }, tokens);
    },
    async revoke(tokens) {
      await call({ provider: PROVIDER, url: "https://oauth2.googleapis.com/revoke", method: "POST", form: { token: tokens.refreshToken ?? tokens.accessToken }, retries: 0 });
    },
    async listBusy(accessToken, from, to) {
      const r = await call<FreeBusyResponse>({
        provider: PROVIDER,
        url: `${API}/freeBusy`,
        method: "POST",
        headers: auth(accessToken),
        json: { timeMin: from.toISOString(), timeMax: to.toISOString(), items: [{ id: "primary" }] },
      });
      const calendars = Object.values(r?.calendars ?? {});
      // Fehler je Kalender (z. B. notFound) dürfen nicht als „alles frei“ gelten
      if (calendars.length === 0 || calendars.some((c) => c.errors?.length)) throw new ConnectorError("invalid_response", PROVIDER);
      return calendars.flatMap((c) => c.busy ?? []).map((b) => ({ start: new Date(b.start), end: new Date(b.end) }));
    },
    async createEvent(accessToken, event) {
      const id = googleEventId(event.bookingId);
      try {
        await call({
          provider: PROVIDER,
          url: `${API}/calendars/primary/events?sendUpdates=none`,
          method: "POST",
          headers: auth(accessToken),
          json: {
            id,
            summary: event.summary,
            description: event.description,
            start: { dateTime: event.start.toISOString(), timeZone: "Europe/Berlin" },
            end: { dateTime: event.end.toISOString(), timeZone: "Europe/Berlin" },
            transparency: "opaque",
            reminders: { useDefault: true },
            extendedProperties: { private: { tresen_booking_id: event.bookingId } },
          },
        });
      } catch (e) {
        // 409 „duplicate“: Der Termin mit dieser ID existiert bereits (z. B. Antwort ging verloren) → Erfolg
        if (!(e instanceof ConnectorError && e.status === 409)) throw e;
      }
      return id;
    },
    async deleteEvent(accessToken, eventId) {
      try {
        await call({ provider: PROVIDER, url: `${API}/calendars/primary/events/${encodeURIComponent(eventId)}?sendUpdates=none`, method: "DELETE", headers: auth(accessToken) });
      } catch (e) {
        // 410 Gone (bereits gelöscht) und 404: nichts mehr zu tun
        if (!(e instanceof ConnectorError && (e.status === 410 || e.status === 404))) throw e;
      }
    },
  };
}
