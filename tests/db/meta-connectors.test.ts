import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getConnection, saveConnection } from "@/server/connectors/store";
import { processLeadgenWebhook } from "@/server/meta/leads";
import { syncAllTemplates, syncTemplatesForBusiness } from "@/server/meta/templates";
import { anonDb, cleanupFixtures, createBusinessFixture, serviceDb, TEST_PASSWORD, userDb, type BusinessFixture } from "../support/db";
import { testConfig } from "../support/engine";
import { fakeFetch, fixture } from "../support/fixtures";

/** Aufgabe 41: Vorlagenstatus aus Meta, Leads aus Lead-Anzeigen mit Einwilligungsprüfung. */

const config = { ...testConfig(), mode: "connected" as const, isDemo: false, encryptionKey: randomBytes(32).toString("base64"), meta: { graphVersion: "v24.0" } };
const db = () => serviceDb() as never;
const WABA = "102290129340398";
const PAGE = "777000111222";
const noSleep = async () => undefined;
let a: BusinessFixture;
let b: BusinessFixture;

beforeAll(async () => {
  a = await createBusinessFixture("meta-a");
  b = await createBusinessFixture("meta-b");
  expect((await saveConnection(db(), config, { businessId: a.businessId, provider: "meta", secret: { accessToken: "EAAtesttoken-nicht-echt" }, accountLabel: "Studio", config: { wabaId: WABA, pageId: PAGE } })).ok).toBe(true);
  await serviceDb().from("message_templates").insert([
    { business_id: a.businessId, name: "termin_erinnerung", category: "utility", status: "submitted", body: "Hallo {{1}}, {{2}}" },
    { business_id: a.businessId, name: "rueckhol_aktion", category: "marketing", status: "approved", body: "Hallo {{1}}" },
    { business_id: a.businessId, name: "warteliste_frei", category: "utility", status: "draft", body: "Hallo {{1}}, {{2}}" },
    { business_id: a.businessId, name: "nur_bei_uns", category: "marketing", status: "approved", body: "Hallo {{1}}" },
    { business_id: b.businessId, name: "termin_erinnerung", category: "utility", status: "submitted", body: "Hallo {{1}}, {{2}}" },
  ]).throwOnError();
});
afterAll(cleanupFixtures);

const templates = (extra: Record<string, unknown> = {}) =>
  fakeFetch({
    [`GET /v24.0/${WABA}/message_templates?fields=name,language,status,category&limit=100&after=`]: { json: fixture("meta", "templates-page2") },
    [`GET /v24.0/${WABA}/message_templates`]: { json: fixture("meta", "templates-page1") },
    ...(extra as Record<string, never>),
  });
const statusOf = async (businessId: string) =>
  Object.fromEntries(((await serviceDb().from("message_templates").select("name, status").eq("business_id", businessId)).data ?? []).map((t) => [t.name, t.status]));

describe("Vorlagen-Abgleich", () => {
  it("übernimmt den Status aus Meta – nur für den verbundenen Betrieb", async () => {
    const f = templates();
    const r = await syncTemplatesForBusiness(db(), config, a.businessId, { fetch: f.fetch, sleep: noSleep });
    expect(r).toEqual({ updated: 4, unchanged: 0, unknown: 1 });
    expect(await statusOf(a.businessId)).toEqual({
      termin_erinnerung: "approved",
      rueckhol_aktion: "rejected",
      // de_DE bei Meta passt zu „de“ bei uns
      warteliste_frei: "submitted",
      // bei Meta unbekannt: gilt nicht (mehr) als freigegeben
      nur_bei_uns: "submitted",
    });
    expect(await statusOf(b.businessId)).toEqual({ termin_erinnerung: "submitted" });
    expect((await getConnection(db(), a.businessId, "meta"))?.lastSyncAt).not.toBeNull();
    // zweiter Lauf ändert nichts
    expect((await syncTemplatesForBusiness(db(), config, a.businessId, { fetch: templates().fetch, sleep: noSleep })).updated).toBe(0);
  });

  it("abgelaufenes Token: Verbindung zeigt den Fehler, Status bleibt unverändert, andere Betriebe laufen weiter", async () => {
    const f = fakeFetch({ [`GET /v24.0/${WABA}/message_templates`]: { status: 400, json: fixture("meta", "error-token") } });
    const before = await statusOf(a.businessId);
    const r = await syncAllTemplates(db(), config, { fetch: f.fetch, sleep: noSleep });
    expect(r).toMatchObject({ failed: 1, updated: 0 });
    expect(await statusOf(a.businessId)).toEqual(before);
    const conn = await getConnection(db(), a.businessId, "meta");
    expect(conn?.status).toBe("error");
    expect(conn?.lastError).toBeTruthy();
    expect(conn?.lastError).not.toContain("EAAtesttoken");
    // wieder verbinden für die folgenden Tests
    await saveConnection(db(), config, { businessId: a.businessId, provider: "meta", secret: { accessToken: "EAAtesttoken-nicht-echt" }, accountLabel: "Studio", config: { wabaId: WABA, pageId: PAGE } });
  });
});

describe("Lead-Anzeigen", () => {
  const leadFetch = () =>
    fakeFetch({ "GET /v24.0/444444444444": { json: fixture("meta", "lead") }, "GET /v24.0/555555555555": { json: fixture("meta", "lead-no-consent") } });
  const hook = (leadgenId: string, pageId = PAGE) => ({ object: "page", entry: [{ id: pageId, changes: [{ field: "leadgen", value: { leadgen_id: leadgenId, page_id: pageId } }] }] });

  it("Lead mit Einwilligungsfeld: Kontakt mit Herkunft „Lead-Anzeige“ und dokumentierter Einwilligung", async () => {
    const f = leadFetch();
    const r = await processLeadgenWebhook(db(), config, fixture("meta", "webhook-leadgen"), { fetch: f.fetch, sleep: noSleep });
    expect(r).toMatchObject({ received: 1, created: 1, failed: 0 });
    const { data: contact } = await serviceDb().from("contacts").select("id, display_name, phone, source, lifecycle").eq("business_id", a.businessId).eq("phone", "+491705550123").single();
    expect(contact).toMatchObject({ display_name: "Lena Beispiel", source: "lead_ad", lifecycle: "lead" });
    const { data: perm } = await serviceDb().from("communication_permissions").select("kind, status, source, consent_method, consent_note").eq("contact_id", contact!.id).single();
    expect(perm).toEqual({ kind: "marketing", status: "granted", source: "lead_form", consent_method: "form", consent_note: "Lead-Formular, Feld „einwilligung_whatsapp“" });
    // es wurde nichts verschickt
    expect((await serviceDb().from("conversations").select("id").eq("contact_id", contact!.id)).data).toHaveLength(0);

    // Meta stellt denselben Webhook noch einmal zu: nichts doppelt, kein zweiter Abruf
    const again = leadFetch();
    expect(await processLeadgenWebhook(db(), config, fixture("meta", "webhook-leadgen"), { fetch: again.fetch })).toMatchObject({ duplicate: 1, created: 0 });
    expect(again.calls).toHaveLength(0);
    expect((await serviceDb().from("contacts").select("id").eq("business_id", a.businessId).eq("phone", "+491705550123")).data).toHaveLength(1);
  });

  it("Lead ohne Einwilligungsfeld: Kontakt ja, Werbe-Erlaubnis nein", async () => {
    await processLeadgenWebhook(db(), config, hook("555555555555"), { fetch: leadFetch().fetch });
    const { data: contact } = await serviceDb().from("contacts").select("id, display_name").eq("business_id", a.businessId).eq("phone", "+4915155501234").single();
    expect(contact!.display_name).toBe("Tom Muster");
    expect((await serviceDb().from("communication_permissions").select("id").eq("contact_id", contact!.id)).data).toHaveLength(0);
  });

  it("ein früherer Widerspruch wird durch ein Formular nie überschrieben", async () => {
    const svc = serviceDb();
    const { data: contact } = await svc.from("contacts").insert({ business_id: a.businessId, display_name: "Widerspruch", phone: "+491705550999", source: "whatsapp" }).select("id").single().throwOnError();
    await svc.from("communication_permissions").insert({ business_id: a.businessId, contact_id: contact!.id, kind: "marketing", status: "revoked", source: "chat_opt_out" }).throwOnError();
    const { data } = await svc.rpc("record_lead_ad", { p_business_id: a.businessId, p_leadgen_id: "666666666666", p_name: "Anderer Name", p_phone: "+491705550999", p_consent: true, p_consent_note: "Formular" });
    expect(data![0]).toMatchObject({ outcome: "updated", contact_id: contact!.id });
    expect((await svc.from("communication_permissions").select("status, source").eq("contact_id", contact!.id).single()).data).toEqual({ status: "revoked", source: "chat_opt_out" });
    // bestehender Kontakt behält Namen und Herkunft
    expect((await svc.from("contacts").select("display_name, source").eq("id", contact!.id).single()).data).toEqual({ display_name: "Widerspruch", source: "whatsapp" });
  });

  it("unbekannte Seite oder ungültige Nummer: nichts wird angelegt", async () => {
    const f = leadFetch();
    expect(await processLeadgenWebhook(db(), config, hook("444444444444", "999000111222"), { fetch: f.fetch })).toMatchObject({ skipped: 1, created: 0 });
    expect(f.calls).toHaveLength(0);
    const { data } = await serviceDb().rpc("record_lead_ad", { p_business_id: a.businessId, p_leadgen_id: "777777777777", p_name: "Ohne Nummer", p_phone: "12345", p_consent: true, p_consent_note: "x" });
    expect(data![0].outcome).toBe("no_phone");
    expect((await serviceDb().from("contacts").select("id").eq("business_id", a.businessId).eq("display_name", "Ohne Nummer")).data).toHaveLength(0);
  });

  it("Meta nicht erreichbar: Verbindung zeigt den Fehler, der Lead kann später erneut zugestellt werden", async () => {
    const f = fakeFetch({ "GET /v24.0/888888888888": { status: 400, json: fixture("meta", "error-token") } });
    expect(await processLeadgenWebhook(db(), config, hook("888888888888"), { fetch: f.fetch, sleep: noSleep })).toMatchObject({ failed: 1 });
    expect((await serviceDb().from("meta_lead_events").select("id").eq("leadgen_id", "888888888888")).data).toHaveLength(0);
    expect((await getConnection(db(), a.businessId, "meta"))?.status).toBe("error");
  });
});

describe("Zugriff", () => {
  it("Lead-Ereignisse nur fürs eigene Team lesbar; Aufnahme nur durch den Server; Zugangsdaten nie lesbar", async () => {
    const staff = await userDb(a.staffEmail, TEST_PASSWORD);
    const other = await userDb(b.ownerEmail, TEST_PASSWORD);
    expect(((await staff.from("meta_lead_events").select("leadgen_id").eq("business_id", a.businessId)).data ?? []).length).toBeGreaterThanOrEqual(2);
    expect((await other.from("meta_lead_events").select("leadgen_id").eq("business_id", a.businessId)).data).toHaveLength(0);
    expect((await anonDb().from("meta_lead_events").select("leadgen_id")).data ?? []).toHaveLength(0);
    expect((await staff.from("meta_lead_events").insert({ business_id: a.businessId, leadgen_id: "1234567", outcome: "created" }).select()).error).not.toBeNull();
    expect((await staff.rpc("record_lead_ad", { p_business_id: a.businessId, p_leadgen_id: "1234567", p_name: "x", p_phone: "+491700000000", p_consent: true, p_consent_note: "x" })).error).not.toBeNull();
    const secret = await staff.from("connections").select("secret_ciphertext").eq("business_id", a.businessId);
    expect(secret.error ?? secret.data?.every((r) => !("secret_ciphertext" in r && r.secret_ciphertext))).toBeTruthy();
  });
});
