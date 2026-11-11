import { describe, expect, it } from "vitest";
import { icalEscape, icalFold, renderIcal } from "@/domain/ical";
import { createGoogleCalendar, googleEventId, GOOGLE_SCOPES } from "@/server/calendar/google";
import { createMicrosoftCalendar } from "@/server/calendar/microsoft";
import { signOAuthState, verifyOAuthState } from "@/server/calendar/oauth-state";
import { fakeFetch, fixture } from "../support/fixtures";

/**
 * Aufgabe 44 – Vertragstests der Kalender-Clients gegen Beispielantworten im Format der offiziellen Doku
 * (Google Calendar API v3 / OAuth 2.0, Microsoft identity platform / Graph v1.0). Kein Netz, keine echten Zugänge.
 */

const client = { clientId: "client-id.apps.example.test", clientSecret: "client-secret-nicht-echt" };
const sleep = async () => undefined;
const form = (body: string | null) => Object.fromEntries(new URLSearchParams(body ?? ""));
const from = new Date("2026-11-16T00:00:00Z");
const to = new Date("2026-11-17T00:00:00Z");
const booking = { bookingId: "0f0e0d0c-0b0a-4900-8000-000000000001", summary: "Haarschnitt – Mara V.", description: "Gebucht über Tresen AI · Lena", start: new Date("2026-11-16T15:00:00Z"), end: new Date("2026-11-16T15:45:00Z") };
const tokens = { accessToken: "alt", refreshToken: "refresh-alt", expiresAt: "2026-11-11T00:00:00.000Z" };

describe("Google Calendar", () => {
  const google = (routes: Parameters<typeof fakeFetch>[0]) => {
    const f = fakeFetch(routes);
    return { api: createGoogleCalendar(client, { fetch: f.fetch, sleep }), calls: f.calls };
  };

  it("Zustimmungsseite: enge Scopes, Refresh-Token angefordert, state gebunden", () => {
    const url = new URL(createGoogleCalendar(client).authorizationUrl({ state: "s.t", redirectUri: "https://app.example.test/api/connect/google_calendar/callback" }));
    expect(`${url.origin}${url.pathname}`).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ client_id: client.clientId, response_type: "code", access_type: "offline", prompt: "consent", state: "s.t", redirect_uri: "https://app.example.test/api/connect/google_calendar/callback" });
    expect(url.searchParams.get("scope")!.split(" ")).toEqual(GOOGLE_SCOPES);
    // kein Vollzugriff auf Kalender
    expect(url.searchParams.get("scope")).not.toMatch(/auth\/calendar(\s|$)/);
  });

  it("Code einlösen und erneuern: Formularfelder laut Doku; beim Erneuern bleibt das Refresh-Token erhalten", async () => {
    const g = google({ "POST https://oauth2.googleapis.com/token": [{ json: fixture("google", "token") }, { json: fixture("google", "token-refreshed") }] });
    const first = await g.api.exchangeCode({ code: "4/P7q7W91a-oMsCeLvIaQm6bTrgtp7", redirectUri: "https://app.example.test/cb" });
    expect(form(g.calls[0].body)).toEqual({ client_id: client.clientId, client_secret: client.clientSecret, code: "4/P7q7W91a-oMsCeLvIaQm6bTrgtp7", redirect_uri: "https://app.example.test/cb", grant_type: "authorization_code" });
    expect(first).toMatchObject({ accessToken: "1/fFAGRNJru1FTz70BzhT3Zg", refreshToken: "1//xEoDL4iW3cxlI7yDbSRFYNG01kVKM2C-259HOF2aQbI" });
    expect(new Date(first.expiresAt).getTime()).toBeGreaterThan(Date.now() + 3000_000);

    const refreshed = await g.api.refresh(first);
    expect(form(g.calls[1].body)).toMatchObject({ grant_type: "refresh_token", refresh_token: first.refreshToken });
    expect(refreshed).toMatchObject({ accessToken: "1/neuesAccessToken", refreshToken: first.refreshToken });
  });

  it("widerrufenes Refresh-Token (invalid_grant) → Anmeldefehler ohne Wiederholung; ohne Refresh-Token ebenso", async () => {
    const g = google({ "POST https://oauth2.googleapis.com/token": { status: 400, json: fixture("google", "error-invalid-grant") } });
    await expect(g.api.refresh(tokens)).rejects.toMatchObject({ kind: "auth" });
    expect(g.calls).toHaveLength(1);
    await expect(g.api.refresh({ ...tokens, refreshToken: undefined })).rejects.toMatchObject({ kind: "auth" });
  });

  it("freeBusy: Anfrage laut Doku, belegte Zeiten als Intervalle; Kalenderfehler gelten nie als „alles frei“", async () => {
    const g = google({ "POST /calendar/v3/freeBusy": { json: fixture("google", "freebusy") } });
    const busy = await g.api.listBusy("tok", from, to);
    expect(g.calls[0].headers.authorization).toBe("Bearer tok");
    expect(JSON.parse(g.calls[0].body!)).toEqual({ timeMin: "2026-11-16T00:00:00.000Z", timeMax: "2026-11-17T00:00:00.000Z", items: [{ id: "primary" }] });
    expect(busy.map((b) => [b.start.toISOString(), b.end.toISOString()])).toEqual([
      ["2026-11-16T09:00:00.000Z", "2026-11-16T10:30:00.000Z"],
      ["2026-11-16T13:00:00.000Z", "2026-11-16T14:00:00.000Z"],
    ]);
    const broken = google({ "POST /calendar/v3/freeBusy": { json: fixture("google", "freebusy-error") } });
    await expect(broken.api.listBusy("tok", from, to)).rejects.toMatchObject({ kind: "invalid_response" });
  });

  it("Termin anlegen: ID aus der Buchung (keine Dubletten), keine Einladungen; 409 „duplicate“ gilt als Erfolg", async () => {
    const g = google({ "POST /calendar/v3/calendars/primary/events": [{ json: fixture("google", "event") }, { status: 409, json: fixture("google", "error-duplicate") }] });
    const id = await g.api.createEvent("tok", booking);
    expect(id).toBe(googleEventId(booking.bookingId));
    expect(id).toMatch(/^[a-v0-9]{5,1024}$/);
    expect(g.calls[0].url).toContain("sendUpdates=none");
    const body = JSON.parse(g.calls[0].body!);
    expect(body).toMatchObject({ id, summary: "Haarschnitt – Mara V.", start: { dateTime: "2026-11-16T15:00:00.000Z", timeZone: "Europe/Berlin" }, end: { dateTime: "2026-11-16T15:45:00.000Z" }, transparency: "opaque", extendedProperties: { private: { tresen_booking_id: booking.bookingId } } });
    expect(body).not.toHaveProperty("attendees");
    expect(await g.api.createEvent("tok", booking)).toBe(id);
  });

  it("Termin löschen: 410 Gone und 404 bedeuten „schon weg“; 401 bleibt ein Fehler", async () => {
    for (const reply of [{ status: 204 }, { status: 410, json: fixture("google", "error-gone") }, { status: 404, json: {} }]) {
      const g = google({ "DELETE /calendar/v3/calendars/primary/events/": reply });
      await expect(g.api.deleteEvent("tok", "abc")).resolves.toBeUndefined();
    }
    const g = google({ "DELETE /calendar/v3/calendars/primary/events/": { status: 401, json: fixture("google", "error-auth") } });
    await expect(g.api.deleteEvent("tok", "abc")).rejects.toMatchObject({ kind: "auth", status: 401 });
  });

  it("Rate-Limit kommt bei Google als 403 mit Grund rateLimitExceeded → Backoff und Wiederholung, kein „Zugang abgelaufen“", async () => {
    const g = google({ "POST /calendar/v3/freeBusy": [{ status: 403, json: fixture("google", "error-rate-limit") }, { json: fixture("google", "freebusy") }] });
    expect(await g.api.listBusy("tok", from, to)).toHaveLength(2);
    expect(g.calls).toHaveLength(2);
    const down = google({ "POST /calendar/v3/freeBusy": { status: 403, json: fixture("google", "error-rate-limit") } });
    await expect(down.api.listBusy("tok", from, to)).rejects.toMatchObject({ kind: "rate_limit" });
    expect(down.calls).toHaveLength(3);
    // ein echtes 403 ohne Rate-Limit-Grund bleibt ein Berechtigungsfehler
    const forbidden = google({ "POST /calendar/v3/freeBusy": { status: 403, json: { error: { errors: [{ reason: "forbidden" }], code: 403 } } } });
    await expect(forbidden.api.listBusy("tok", from, to)).rejects.toMatchObject({ kind: "auth" });
  });

  it("Widerruf: Token als Formularfeld an den Revoke-Endpunkt", async () => {
    const g = google({ "POST https://oauth2.googleapis.com/revoke": { status: 200, json: {} } });
    await g.api.revoke(tokens);
    expect(form(g.calls[0].body)).toEqual({ token: "refresh-alt" });
  });
});

describe("Microsoft 365 (Graph)", () => {
  const ms = (routes: Parameters<typeof fakeFetch>[0]) => {
    const f = fakeFetch(routes);
    return { api: createMicrosoftCalendar(client, { fetch: f.fetch, sleep }), calls: f.calls };
  };

  it("Zustimmungsseite: offline_access für das Refresh-Token, Calendars.ReadWrite, Mandant „common“", () => {
    const url = new URL(createMicrosoftCalendar(client).authorizationUrl({ state: "s.t", redirectUri: "https://app.example.test/cb" }));
    expect(`${url.origin}${url.pathname}`).toBe("https://login.microsoftonline.com/common/oauth2/v2.0/authorize");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ client_id: client.clientId, response_type: "code", redirect_uri: "https://app.example.test/cb", response_mode: "query", scope: "offline_access Calendars.ReadWrite", state: "s.t" });
    expect(new URL(createMicrosoftCalendar({ ...client, tenant: "contoso.onmicrosoft.com" }).authorizationUrl({ state: "x", redirectUri: "https://a.test" })).pathname).toBe("/contoso.onmicrosoft.com/oauth2/v2.0/authorize");
  });

  it("Refresh-Token rotiert: das neue ersetzt das alte", async () => {
    const m = ms({ "POST https://login.microsoftonline.com/common/oauth2/v2.0/token": [{ json: fixture("microsoft", "token") }, { json: fixture("microsoft", "token-refreshed") }] });
    const first = await m.api.exchangeCode({ code: "OAAABAAAAiL9Kn2Z27UubvWFPbm0gLWQJVzCTE9UkP3pSx1aXxUjq", redirectUri: "https://app.example.test/cb" });
    expect(form(m.calls[0].body)).toEqual({ client_id: client.clientId, client_secret: client.clientSecret, scope: "offline_access Calendars.ReadWrite", code: "OAAABAAAAiL9Kn2Z27UubvWFPbm0gLWQJVzCTE9UkP3pSx1aXxUjq", redirect_uri: "https://app.example.test/cb", grant_type: "authorization_code" });
    expect(first.refreshToken).toBe("AwABAAAAvPM1KaPlrEqdFSBzjqfTGAMxZGUTdM0t4B4...");
    const refreshed = await m.api.refresh(first);
    expect(form(m.calls[1].body)).toMatchObject({ grant_type: "refresh_token", refresh_token: first.refreshToken });
    expect(refreshed).toMatchObject({ accessToken: "neues-access-token", refreshToken: "neues-refresh-token-ersetzt-das-alte" });
  });

  it("abgelaufenes Refresh-Token (invalid_grant) → Anmeldefehler", async () => {
    const m = ms({ "POST https://login.microsoftonline.com/common/oauth2/v2.0/token": { status: 400, json: fixture("microsoft", "error-invalid-grant") } });
    await expect(m.api.refresh(tokens)).rejects.toMatchObject({ kind: "auth" });
  });

  it("calendarView: Zeiten in UTC angefordert, Folgeseiten geladen, „frei“ und abgesagte Einträge zählen nicht", async () => {
    const m = ms({ "GET /v1.0/me/calendarView?startDateTime=2026-11-16T00%3A00%3A00.000Z&endDateTime=2026-11-17T00%3A00%3A00.000Z&%24top=100&%24skip=100": { json: fixture("microsoft", "calendarview-page2") }, "GET /v1.0/me/calendarView": { json: fixture("microsoft", "calendarview-page1") } });
    const busy = await m.api.listBusy("tok", from, to);
    expect(m.calls).toHaveLength(2);
    expect(m.calls[0].headers).toMatchObject({ authorization: "Bearer tok", prefer: 'outlook.timezone="UTC"' });
    const q = new URL(m.calls[0].url).searchParams;
    expect([q.get("startDateTime"), q.get("endDateTime")]).toEqual(["2026-11-16T00:00:00.000Z", "2026-11-17T00:00:00.000Z"]);
    expect(busy.map((b) => [b.start.toISOString(), b.end.toISOString()])).toEqual([
      ["2026-11-16T09:00:00.000Z", "2026-11-16T10:30:00.000Z"],
      ["2026-11-16T13:00:00.000Z", "2026-11-16T14:00:00.000Z"],
    ]);
  });

  it("Folgeseiten werden nur von Microsoft Graph geladen", async () => {
    const page = { ...fixture<Record<string, unknown>>("microsoft", "calendarview-page2"), "@odata.nextLink": "https://boese.example.test/v1.0/me/calendarView?x=1" };
    const m = ms({ "GET /v1.0/me/calendarView": { json: page } });
    await m.api.listBusy("tok", from, to);
    expect(m.calls).toHaveLength(1);
  });

  it("Termin anlegen mit transactionId (Buchungs-ID) → ID aus der Antwort; löschen: 204 und 404 sind Erfolg", async () => {
    const m = ms({ "POST /v1.0/me/events": { status: 201, json: fixture("microsoft", "event-created") }, "DELETE /v1.0/me/events/": [{ status: 204 }, { status: 404, json: { error: { code: "ErrorItemNotFound" } } }] });
    expect(await m.api.createEvent("tok", booking)).toBe("AAMkAGI1AAAt9AHjAAA=");
    expect(JSON.parse(m.calls[0].body!)).toEqual({
      subject: "Haarschnitt – Mara V.",
      body: { contentType: "text", content: "Gebucht über Tresen AI · Lena" },
      start: { dateTime: "2026-11-16T15:00:00", timeZone: "UTC" },
      end: { dateTime: "2026-11-16T15:45:00", timeZone: "UTC" },
      transactionId: booking.bookingId,
    });
    await m.api.deleteEvent("tok", "AAMkAGI1AAAt9AHjAAA=");
    await m.api.deleteEvent("tok", "AAMkAGI1AAAt9AHjAAA=");
    expect(m.calls[1].url).toBe("https://graph.microsoft.com/v1.0/me/events/AAMkAGI1AAAt9AHjAAA%3D");
  });

  it("Drosselung (429 mit Retry-After): wartet die genannte Zeit und wiederholt", async () => {
    const waits: number[] = [];
    const f = fakeFetch({ "GET /v1.0/me/calendarView": [{ status: 429, json: fixture("microsoft", "error-throttled"), headers: { "retry-after": "10" } }, { json: fixture("microsoft", "calendarview-page2") }] });
    const api = createMicrosoftCalendar(client, { fetch: f.fetch, sleep: async (ms) => void waits.push(ms) });
    expect(await api.listBusy("tok", from, to)).toHaveLength(1);
    expect(waits).toEqual([10_000]);
  });
});

describe("OAuth-state", () => {
  const key = Buffer.alloc(32, 7).toString("base64");
  const who = { businessId: "b1", userId: "u1", provider: "google_calendar" };
  it("gültig nur für dieselbe Person, denselben Anbieter, dasselbe Cookie und innerhalb von 10 Minuten", () => {
    const { state, nonce } = signOAuthState(key, who, 1_000_000);
    const ok = { userId: "u1", provider: "google_calendar", nonce };
    expect(verifyOAuthState(key, state, ok, 1_000_000 + 60_000)).toMatchObject({ businessId: "b1" });
    expect(verifyOAuthState(key, state, { ...ok, userId: "u2" }, 1_000_001)).toBeNull();
    expect(verifyOAuthState(key, state, { ...ok, provider: "microsoft_calendar" }, 1_000_001)).toBeNull();
    expect(verifyOAuthState(key, state, { ...ok, nonce: "anderes" }, 1_000_001)).toBeNull();
    expect(verifyOAuthState(key, state, { ...ok, nonce: undefined }, 1_000_001)).toBeNull();
    expect(verifyOAuthState(key, state, ok, 1_000_000 + 11 * 60_000)).toBeNull();
  });
  it("manipulierter Inhalt, fremder Schlüssel und Unsinn werden abgelehnt", () => {
    const { state, nonce } = signOAuthState(key, who, 1_000_000);
    const ok = { userId: "u1", provider: "google_calendar", nonce };
    const [payload, mac] = state.split(".");
    const forged = Buffer.from(JSON.stringify({ ...who, businessId: "fremd", nonce, exp: 9e15 })).toString("base64url");
    expect(verifyOAuthState(key, `${forged}.${mac}`, ok, 1_000_001)).toBeNull();
    expect(verifyOAuthState(Buffer.alloc(32, 9).toString("base64"), state, ok, 1_000_001)).toBeNull();
    expect(verifyOAuthState(key, payload, ok, 1_000_001)).toBeNull();
    expect(verifyOAuthState(key, null, ok)).toBeNull();
    expect(verifyOAuthState(key, "x".repeat(2000), ok)).toBeNull();
  });
});

describe("iCal", () => {
  it("maskiert Sonderzeichen, entfernt Steuerzeichen und bricht lange Zeilen bei 75 Oktetten um – ohne Umlaute zu zerteilen", () => {
    expect(icalEscape("Schnitt; Farbe, Pflege\nNotiz \\ Ende\u0007")).toBe("Schnitt\; Farbe\\, Pflege\\nNotiz \\\\ Ende");
    const folded = icalFold(`SUMMARY:${"ä".repeat(60)}`);
    const lines = folded.split("\r\n");
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.every((l) => Buffer.byteLength(l, "utf8") <= 75)).toBe(true);
    expect(lines.slice(1).every((l) => l.startsWith(" "))).toBe(true);
    expect(folded.replace(/\r\n /g, "")).toBe(`SUMMARY:${"ä".repeat(60)}`);
  });
  it("gültiger Kalender mit UTC-Zeiten und CRLF", () => {
    const ics = renderIcal({ name: "Salon, Test", now: new Date("2026-11-11T10:00:00Z"), events: [{ uid: "b1@tresen.ai", start: new Date("2026-11-16T15:00:00Z"), end: new Date("2026-11-16T15:45:00Z"), summary: "Haarschnitt – Mara", description: "Lena" }] });
    expect(ics.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics).toContain("X-WR-CALNAME:Salon\\, Test\r\n");
    expect(ics).toContain("BEGIN:VEVENT\r\nUID:b1@tresen.ai\r\nDTSTAMP:20261111T100000Z\r\nDTSTART:20261116T150000Z\r\nDTEND:20261116T154500Z\r\nSUMMARY:Haarschnitt – Mara\r\nDESCRIPTION:Lena\r\n");
    expect(ics.split("\r\n").filter((l) => l === "BEGIN:VEVENT")).toHaveLength(1);
    expect(renderIcal({ name: "leer", events: [] })).toContain("END:VCALENDAR");
  });
});
