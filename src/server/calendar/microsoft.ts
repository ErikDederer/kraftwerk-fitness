import "server-only";
import { ConnectorError, connectorFetch } from "@/server/connectors/http";
import { expiryFrom, type BusyInterval, type CalendarProvider, type CalendarTokens, type OAuthClient } from "./types";

/**
 * Microsoft 365 / Outlook (Microsoft Graph v1.0) – nach der offiziellen Doku:
 * - OAuth 2.0 Authorization Code: login.microsoftonline.com/{tenant}/oauth2/v2.0/authorize bzw. /token;
 *   `offline_access` liefert ein Refresh-Token, das bei jeder Erneuerung ERSETZT wird (altes verwerfen)
 * - Belegung: GET /me/calendarView?startDateTime=…&endDateTime=… (funktioniert auch für private Konten;
 *   getSchedule wäre nur für Arbeits-/Schulkonten). Einträge mit showAs „free“ und abgesagte zählen nicht.
 * - Termine: POST /me/events (transactionId = Buchungs-ID gegen doppeltes Anlegen), DELETE /me/events/{id}
 * Berechtigung: Calendars.ReadWrite (delegiert) – deckt Lesen und Schreiben ab.
 */
const PROVIDER = "microsoft_calendar";
export const MICROSOFT_SCOPES = ["offline_access", "Calendars.ReadWrite"];
const GRAPH = "https://graph.microsoft.com/v1.0";
const MAX_PAGES = 10;

type TokenResponse = { access_token?: string; expires_in?: number; refresh_token?: string };
type GraphEvent = { id?: string; isCancelled?: boolean; showAs?: string; start?: { dateTime: string; timeZone?: string }; end?: { dateTime: string; timeZone?: string } };
type CalendarViewResponse = { value?: GraphEvent[]; "@odata.nextLink"?: string };

/** Graph liefert Zeiten ohne Offset in der mit `Prefer: outlook.timezone="UTC"` angeforderten Zone. */
function utc(dateTime: string): Date {
  return new Date(/[zZ]|[+-]\d{2}:?\d{2}$/.test(dateTime) ? dateTime : `${dateTime.replace(/(\.\d{3})\d+$/, "$1")}Z`);
}

export function createMicrosoftCalendar(client: OAuthClient & { tenant?: string }, opts: { fetch?: typeof fetch; sleep?: (ms: number) => Promise<void> } = {}): CalendarProvider {
  const tenant = client.tenant || "common";
  const base = `https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0`;
  const call = <T>(req: Parameters<typeof connectorFetch>[0]) => connectorFetch<T>({ ...req, fetch: opts.fetch, sleep: opts.sleep });
  const auth = (accessToken: string) => ({ authorization: `Bearer ${accessToken}`, prefer: 'outlook.timezone="UTC"' });

  const token = async (form: Record<string, string>, previous?: CalendarTokens): Promise<CalendarTokens> => {
    let r: TokenResponse;
    try {
      r = await call<TokenResponse>({ provider: PROVIDER, url: `${base}/token`, method: "POST", form: { client_id: client.clientId, client_secret: client.clientSecret, scope: MICROSOFT_SCOPES.join(" "), ...form }, retries: 0 });
    } catch (e) {
      // invalid_grant (abgelaufen/widerrufen) → neu verbinden
      if (e instanceof ConnectorError && e.kind === "client") throw new ConnectorError("auth", PROVIDER, e.status);
      throw e;
    }
    if (!r?.access_token) throw new ConnectorError("invalid_response", PROVIDER);
    // Das neue Refresh-Token ersetzt das alte; fehlt es ausnahmsweise, bleibt das bisherige
    return { accessToken: r.access_token, refreshToken: r.refresh_token ?? previous?.refreshToken, expiresAt: expiryFrom(r.expires_in) };
  };

  return {
    key: "microsoft_calendar",
    authorizationUrl({ state, redirectUri }) {
      const q = new URLSearchParams({ client_id: client.clientId, response_type: "code", redirect_uri: redirectUri, response_mode: "query", scope: MICROSOFT_SCOPES.join(" "), state, prompt: "select_account" });
      return `${base}/authorize?${q}`;
    },
    exchangeCode: ({ code, redirectUri }) => token({ code, redirect_uri: redirectUri, grant_type: "authorization_code" }),
    async refresh(tokens) {
      if (!tokens.refreshToken) throw new ConnectorError("auth", PROVIDER);
      return token({ refresh_token: tokens.refreshToken, grant_type: "refresh_token" }, tokens);
    },
    // Microsoft bietet keinen Widerruf einzelner Tokens per API; die Zugangsdaten werden bei uns gelöscht.
    async revoke() {},
    async listBusy(accessToken, from, to) {
      const busy: BusyInterval[] = [];
      let url: string | undefined = `${GRAPH}/me/calendarView?${new URLSearchParams({ startDateTime: from.toISOString(), endDateTime: to.toISOString(), $top: "100" })}`;
      for (let page = 0; url && page < MAX_PAGES; page++) {
        const r: CalendarViewResponse = await call<CalendarViewResponse>({ provider: PROVIDER, url, headers: auth(accessToken) });
        if (!r || !Array.isArray(r.value)) throw new ConnectorError("invalid_response", PROVIDER);
        for (const e of r.value) {
          if (e.isCancelled || e.showAs === "free" || !e.start?.dateTime || !e.end?.dateTime) continue;
          busy.push({ start: utc(e.start.dateTime), end: utc(e.end.dateTime) });
        }
        const next: string | undefined = r["@odata.nextLink"];
        // Folgeseiten nur von Microsoft Graph laden
        url = next && next.startsWith(`${GRAPH}/`) ? next : undefined;
      }
      return busy;
    },
    async createEvent(accessToken, event) {
      const r = await call<{ id?: string }>({
        provider: PROVIDER,
        url: `${GRAPH}/me/events`,
        method: "POST",
        headers: auth(accessToken),
        json: {
          subject: event.summary,
          body: { contentType: "text", content: event.description },
          start: { dateTime: event.start.toISOString().slice(0, 19), timeZone: "UTC" },
          end: { dateTime: event.end.toISOString().slice(0, 19), timeZone: "UTC" },
          transactionId: event.bookingId,
        },
      });
      if (!r?.id) throw new ConnectorError("invalid_response", PROVIDER);
      return r.id;
    },
    async deleteEvent(accessToken, eventId) {
      try {
        await call({ provider: PROVIDER, url: `${GRAPH}/me/events/${encodeURIComponent(eventId)}`, method: "DELETE", headers: auth(accessToken) });
      } catch (e) {
        // Bereits entfernt → nichts mehr zu tun
        if (!(e instanceof ConnectorError && e.status === 404)) throw e;
      }
    },
  };
}
