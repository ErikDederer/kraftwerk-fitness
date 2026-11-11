import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDaysYmd, berlinToUtc, berlinYmd } from "@/lib/time";
import { externalBusy, getCalendarAccess, syncBusinessCalendar } from "@/server/calendar";
import { googleEventId } from "@/server/calendar/google";
import { getConnection, saveConnection } from "@/server/connectors/store";
import { sha256Hex } from "@/server/crypto/secretbox";
import { createSupabaseSchedulingProvider } from "@/server/scheduling/provider";
import { anonDb, cleanupFixtures, createBusinessFixture, serviceDb, userDb, type BusinessFixture } from "../support/db";
import { testConfig } from "../support/engine";
import { fakeFetch, fixture, type Reply } from "../support/fixtures";

/** Aufgabe 44: Zwei-Wege-Abgleich mit dem verbundenen Kalender und Rechte am Kalender-Abo. */

let a: BusinessFixture;
let b: BusinessFixture;
const db = () => serviceDb() as never;
const config = { ...testConfig(), mode: "connected" as const, isDemo: false, encryptionKey: randomBytes(32).toString("base64"), calendar: { google: { clientId: "id", clientSecret: "secret-nicht-echt" } } };
const day = addDaysYmd(berlinYmd(new Date()), 3);
const at = (hm: string) => berlinToUtc(day, hm);
const sleep = async () => undefined;
const net = (routes: Record<string, Reply | Reply[]>) => {
  const f = fakeFetch(routes);
  return { net: { fetch: f.fetch, sleep }, calls: f.calls };
};
const valid = { accessToken: "tok-gueltig", refreshToken: "refresh-1", expiresAt: new Date(Date.now() + 3600_000).toISOString() };

async function book(hm: string, opts: { test?: boolean; fx?: BusinessFixture } = {}) {
  const fx = opts.fx ?? a;
  const { data: contact } = await serviceDb().from("contacts").insert({ business_id: fx.businessId, display_name: "Mara Vogt", source: "website", is_test: opts.test ?? false }).select("id").single().throwOnError();
  const { data, error } = await serviceDb().rpc("book_slot", {
    p_business_id: fx.businessId,
    p_contact_id: contact!.id,
    p_conversation_id: null as unknown as string,
    p_resource_id: fx.resourceId,
    p_service_id: fx.serviceId,
    p_starts_at: at(hm).toISOString(),
    p_party_size: 1,
    p_idempotency_key: `cal:${randomUUID()}`,
    p_created_by: "staff",
  });
  if (error || data![0].status !== "booked") throw new Error(`Buchung fehlgeschlagen: ${error?.message ?? data![0].status}`);
  return data![0].booking_id!;
}
const external = async (id: string) => (await serviceDb().from("bookings").select("external_provider, external_event_id").eq("id", id).single()).data!;

beforeAll(async () => {
  a = await createBusinessFixture("cal-a");
  b = await createBusinessFixture("cal-b");
  for (const fx of [a, b]) {
    await serviceDb()
      .from("availability")
      .insert([1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ business_id: fx.businessId, resource_id: fx.resourceId, weekday, start_time: "08:00", end_time: "20:00" })))
      .throwOnError();
    await serviceDb().from("businesses").update({ booking_lead_minutes: 0 }).eq("id", fx.businessId).throwOnError();
  }
});
afterAll(cleanupFixtures);

describe("Tresen → Kalender", () => {
  let before: string;
  let first: string;

  it("ohne Verbindung passiert nichts", async () => {
    before = await book("08:00");
    const n = net({});
    expect(await syncBusinessCalendar(db(), config, a.businessId, n.net)).toEqual({ pushed: 0, removed: 0, failed: 0 });
    expect(n.calls).toHaveLength(0);
  });

  it("neue Buchung erscheint im Kalender; Testbuchungen und Buchungen von vor dem Verbinden nicht", async () => {
    expect((await saveConnection(db(), config, { businessId: a.businessId, provider: "google_calendar", secret: valid })).ok).toBe(true);
    first = await book("10:00");
    const testBooking = await book("11:00", { test: true });
    const n = net({ "POST /calendar/v3/calendars/primary/events": { json: fixture("google", "event") } });
    expect(await syncBusinessCalendar(db(), config, a.businessId, n.net)).toEqual({ pushed: 1, removed: 0, failed: 0 });
    expect(n.calls).toHaveLength(1);
    const body = JSON.parse(n.calls[0].body!);
    expect(body).toMatchObject({ id: googleEventId(first), summary: "Probetraining – Mara Vogt", start: { dateTime: at("10:00").toISOString() }, end: { dateTime: at("10:30").toISOString() } });
    expect(n.calls[0].headers.authorization).toBe("Bearer tok-gueltig");
    expect(await external(first)).toEqual({ external_provider: "google_calendar", external_event_id: googleEventId(first) });
    expect((await external(testBooking)).external_event_id).toBeNull();
    expect((await external(before)).external_event_id).toBeNull();
    expect(await getConnection(db(), a.businessId, "google_calendar")).toMatchObject({ status: "connected", lastError: null });
    expect((await getConnection(db(), a.businessId, "google_calendar"))!.lastSyncAt).not.toBeNull();

    // zweiter Lauf: nichts mehr zu tun, kein Aufruf
    const again = net({});
    expect(await syncBusinessCalendar(db(), config, a.businessId, again.net)).toEqual({ pushed: 0, removed: 0, failed: 0 });
    expect(again.calls).toHaveLength(0);
  });

  it("abgesagte Buchung verschwindet aus dem Kalender", async () => {
    await serviceDb().from("bookings").update({ status: "cancelled", cancelled_at: new Date().toISOString() }).eq("id", first).throwOnError();
    const n = net({ "DELETE /calendar/v3/calendars/primary/events/": { status: 204 } });
    expect(await syncBusinessCalendar(db(), config, a.businessId, n.net)).toEqual({ pushed: 0, removed: 1, failed: 0 });
    expect(n.calls[0].url).toContain(`/events/${googleEventId(first)}`);
    expect(await external(first)).toEqual({ external_provider: null, external_event_id: null });
  });

  it("Rate-Limit des Anbieters: Verbindung zeigt den Grund, die Buchung wird beim nächsten Lauf nachgeholt", async () => {
    const id = await book("12:00");
    const limited = net({ "POST /calendar/v3/calendars/primary/events": { status: 429, json: fixture("google", "error-rate-limit") } });
    expect(await syncBusinessCalendar(db(), config, a.businessId, limited.net)).toMatchObject({ pushed: 0, failed: 1 });
    expect(await getConnection(db(), a.businessId, "google_calendar")).toMatchObject({ status: "error", lastError: "Der Anbieter begrenzt gerade die Anfragen. Wir versuchen es automatisch später erneut." });
    expect((await external(id)).external_event_id).toBeNull();

    const ok = net({ "POST /calendar/v3/calendars/primary/events": { json: fixture("google", "event") } });
    expect(await syncBusinessCalendar(db(), config, a.businessId, ok.net)).toMatchObject({ pushed: 1, failed: 0 });
    expect(await getConnection(db(), a.businessId, "google_calendar")).toMatchObject({ status: "connected", lastError: null });
  });

  it("abgelaufenes Access-Token wird erneuert und verschlüsselt gespeichert", async () => {
    await saveConnection(db(), config, { businessId: a.businessId, provider: "google_calendar", secret: { ...valid, accessToken: "alt", expiresAt: new Date(Date.now() - 1000).toISOString() } });
    const n = net({ "POST https://oauth2.googleapis.com/token": { json: fixture("google", "token-refreshed") } });
    const access = await getCalendarAccess(db(), config, a.businessId, n.net);
    expect(access).toMatchObject({ key: "google_calendar", accessToken: "1/neuesAccessToken" });
    // beim nächsten Mal ohne erneuten Token-Aufruf
    const quiet = net({});
    expect((await getCalendarAccess(db(), config, a.businessId, quiet.net))?.accessToken).toBe("1/neuesAccessToken");
    expect(quiet.calls).toHaveLength(0);
    const { data: raw } = await serviceDb().from("connections").select("secret_ciphertext").eq("business_id", a.businessId).single();
    expect(raw!.secret_ciphertext).not.toContain("neuesAccessToken");
  });

  it("widerrufener Zugang: Verbindung wird als Fehler mit Lösung markiert, es wird nichts übertragen", async () => {
    await saveConnection(db(), config, { businessId: a.businessId, provider: "google_calendar", secret: { ...valid, expiresAt: new Date(Date.now() - 1000).toISOString() } });
    await book("14:00");
    const n = net({ "POST https://oauth2.googleapis.com/token": { status: 400, json: fixture("google", "error-invalid-grant") } });
    expect(await syncBusinessCalendar(db(), config, a.businessId, n.net)).toEqual({ pushed: 0, removed: 0, failed: 0 });
    expect(n.calls).toHaveLength(1);
    expect(await getConnection(db(), a.businessId, "google_calendar")).toMatchObject({ status: "error", lastError: "Zugang abgelaufen oder widerrufen. Bitte neu verbinden." });
  });
});

describe("Kalender → Tresen", () => {
  beforeAll(async () => {
    await saveConnection(db(), config, { businessId: b.businessId, provider: "google_calendar", secret: valid });
  });

  it("belegte Zeiten aus dem Kalender blockieren die Ressource in der Verfügbarkeit", async () => {
    const busy = { calendars: { primary: { busy: [{ start: at("09:00").toISOString(), end: at("10:30").toISOString() }] } } };
    const n = net({ "POST /calendar/v3/freeBusy": { json: busy } });
    const r = await externalBusy(db(), config, b.businessId, at("00:00"), at("23:59"), n.net);
    expect(r?.busy.map((x) => [x.start.toISOString(), x.end.toISOString()])).toEqual([[at("09:00").toISOString(), at("10:30").toISOString()]]);
    expect(r?.resourceId).toBeNull();
  });

  it("gilt die Verbindung nur für eine Ressource, bleiben andere frei", async () => {
    const { data: other } = await serviceDb().from("resources").insert({ business_id: b.businessId, name: "Zweite Person" }).select("id").single().throwOnError();
    await serviceDb().from("connections").update({ config: { resource_id: b.resourceId } }).eq("business_id", b.businessId).throwOnError();
    const n = net({ "POST /calendar/v3/freeBusy": { json: { calendars: { primary: { busy: [{ start: at("09:00").toISOString(), end: at("10:00").toISOString() }] } } } } });
    expect((await externalBusy(db(), config, b.businessId, at("00:00"), at("23:59"), n.net))?.resourceId).toBe(b.resourceId);
    await serviceDb().from("resources").delete().eq("id", other!.id);
    await serviceDb().from("connections").update({ config: {} }).eq("business_id", b.businessId).throwOnError();
  });

  it("Störung beim Anbieter: Buchen bleibt möglich (leere Liste), die Verbindung zeigt den Fehler", async () => {
    const n = net({ "POST /calendar/v3/freeBusy": { status: 503, json: {} } });
    const r = await externalBusy(db(), config, b.businessId, at("00:00"), at("23:59"), n.net);
    expect(r).toEqual({ busy: [], resourceId: null });
    expect(await getConnection(db(), b.businessId, "google_calendar")).toMatchObject({ status: "error", lastError: "Der Anbieter meldet eine Störung. Wir versuchen es automatisch erneut." });
  });

  it("ohne Kalender-Konfiguration fragt die Verfügbarkeit keinen Anbieter", async () => {
    const provider = createSupabaseSchedulingProvider(db(), testConfig());
    const { busy } = await provider.getAvailability(b.businessId, [b.resourceId], at("00:00"), at("23:59"));
    expect(busy).toEqual([]);
  });
});

describe("Kalender-Abo: Rechte", () => {
  it("Inhaber·in sieht ihre Abos ohne Token-Hash; Team und anonym nichts; kein Schreiben über die API", async () => {
    const hash = sha256Hex(randomBytes(32).toString("base64url"));
    await serviceDb().from("calendar_feeds").insert({ business_id: a.businessId, token_hash: hash }).throwOnError();
    const owner = await userDb(a.ownerEmail);
    const { data } = await owner.from("calendar_feeds").select("id, business_id, resource_id, revoked_at");
    expect(data).toHaveLength(1);
    expect(data![0].business_id).toBe(a.businessId);
    expect((await owner.from("calendar_feeds").select("token_hash")).error).not.toBeNull();
    expect((await (await userDb(a.staffEmail)).from("calendar_feeds").select("id")).data ?? []).toHaveLength(0);
    expect((await (await userDb(b.ownerEmail)).from("calendar_feeds").select("id")).data ?? []).toHaveLength(0);
    expect((await anonDb().from("calendar_feeds").select("id")).data ?? []).toHaveLength(0);
    expect((await owner.from("calendar_feeds").insert({ business_id: a.businessId, token_hash: sha256Hex("x") })).error).not.toBeNull();
    await owner.from("calendar_feeds").update({ revoked_at: new Date().toISOString() }).eq("business_id", a.businessId);
    expect((await serviceDb().from("calendar_feeds").select("revoked_at").eq("token_hash", hash).single()).data!.revoked_at).toBeNull();
  });
});
