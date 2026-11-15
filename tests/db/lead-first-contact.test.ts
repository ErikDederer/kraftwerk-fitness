import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { quarterOf } from "@/domain/pricing";
import type { CampaignSender, TemplateMessage } from "@/server/campaigns/sender";
import { contactPendingLeads } from "@/server/meta/first-contact";
import { cleanupFixtures, createBusinessFixture, serviceDb, TEST_PASSWORD, userDb, type BusinessFixture } from "../support/db";
import { send, testConfig } from "../support/engine";

/** Leads aus Anzeigen: erst darf der Lead selbst schreiben – sonst meldet sich der Betrieb genau einmal. */

const config = testConfig();
const HOUR = 3_600_000;
let a: BusinessFixture;
let b: BusinessFixture;

function recorder(fail = false) {
  const log: TemplateMessage[] = [];
  const sender: CampaignSender = {
    kind: "demo",
    async send(msg) {
      if (fail) throw new Error("WhatsApp nicht erreichbar");
      log.push(msg);
      return { externalId: `t:${log.length}` };
    },
  };
  return { log, sender };
}
const run = (now: Date, sender: CampaignSender | null) => contactPendingLeads(serviceDb() as never, config, now, { sender, quietHours: null });

let n = 0;
/** Lead wie aus dem Webhook; `consent` = Einwilligungsfeld im Formular bejaht. */
async function lead(consent: boolean, fx: BusinessFixture = a) {
  n += 1;
  const phone = `+4917055${String(50000 + n)}`;
  const leadgenId = String(900000000000 + n);
  const { data } = await serviceDb().rpc("record_lead_ad", { p_business_id: fx.businessId, p_leadgen_id: leadgenId, p_name: `Lead Nummer${n}`, p_phone: phone, p_consent: consent, p_consent_note: "Lead-Formular" });
  const { data: event } = await serviceDb().from("meta_lead_events").select("id, created_at").eq("business_id", fx.businessId).eq("leadgen_id", leadgenId).single();
  return { contactId: data![0].contact_id as string, eventId: event!.id, createdAt: new Date(event!.created_at), phone };
}
const state = async (eventId: string) => (await serviceDb().from("meta_lead_events").select("first_contact_status, first_contact_note").eq("id", eventId).single()).data!;

beforeAll(async () => {
  a = await createBusinessFixture("lead-a");
  b = await createBusinessFixture("lead-b");
  const db = serviceDb();
  await db.from("business_subscriptions").insert([
    { business_id: a.businessId, plan_code: "pro", status: "active" },
    { business_id: b.businessId, plan_code: "pro", status: "active" },
  ]).throwOnError();
  await db.from("message_templates").insert([
    { business_id: a.businessId, name: "lead_begruessung", category: "marketing", status: "approved", body: "Hallo {{1}}, danke für dein Interesse! Wann passt es dir? STOPP = keine Nachrichten." },
    // Betrieb b hat die Vorlage nur eingereicht – nicht freigegeben
    { business_id: b.businessId, name: "lead_begruessung", category: "marketing", status: "submitted", body: "Hallo {{1}}!" },
  ]).throwOnError();
});
afterAll(cleanupFixtures);

describe("Erstkontakt zu Leads", () => {
  it("wartet erst die eingestellte Zeit, schreibt dann genau einmal mit der freigegebenen Vorlage", async () => {
    const l = await lead(true);
    const r = recorder();
    expect((await run(new Date(l.createdAt.getTime() + 0.5 * HOUR), r.sender)).waiting).toBeGreaterThanOrEqual(1);
    expect(r.log).toHaveLength(0);

    const out = await run(new Date(l.createdAt.getTime() + 3 * HOUR), r.sender);
    expect(out.sent).toBe(1);
    expect(r.log).toHaveLength(1);
    expect(r.log[0]).toMatchObject({ contactId: l.contactId, phone: l.phone, template: { name: "lead_begruessung", category: "marketing" }, params: ["Lead"] });
    expect(r.log[0].rendered).toMatch(/^Hallo Lead, danke für dein Interesse!/);
    expect(await state(l.eventId)).toEqual({ first_contact_status: "sent", first_contact_note: null });
    // Quartalsgrenze gebucht, Kosten erfasst
    const { data: sends } = await serviceDb().from("marketing_sends").select("quarter").eq("contact_id", l.contactId);
    expect(sends).toEqual([{ quarter: quarterOf(new Date(l.createdAt.getTime() + 3 * HOUR)) }]);

    await run(new Date(l.createdAt.getTime() + 5 * HOUR), r.sender);
    expect(r.log).toHaveLength(1);
  });

  it("der Lead schreibt selbst: der Betrieb schreibt nicht von sich aus", async () => {
    const l = await lead(true);
    const db = serviceDb();
    const { data: conv } = await db.from("conversations").insert({ business_id: a.businessId, contact_id: l.contactId, channel: "whatsapp" }).select("id").single().throwOnError();
    await send(a.businessId, conv!.id, "Hallo, ich habe eure Anzeige gesehen");
    const r = recorder();
    const out = await run(new Date(l.createdAt.getTime() + 3 * HOUR), r.sender);
    expect(out.self).toBe(1);
    expect(r.log).toHaveLength(0);
    expect(await state(l.eventId)).toEqual({ first_contact_status: "self", first_contact_note: "hat selbst geschrieben" });
  });

  it("ohne Einwilligung im Formular oder nach Widerspruch: nie", async () => {
    const none = await lead(false);
    const revoked = await lead(true);
    await serviceDb().from("communication_permissions").update({ status: "revoked", source: "chat_opt_out" }).eq("contact_id", revoked.contactId).eq("kind", "marketing").throwOnError();
    const r = recorder();
    await run(new Date(Date.now() + 3 * HOUR), r.sender);
    expect(r.log).toHaveLength(0);
    // ohne Einwilligung wird der Lead gar nicht erst vorgemerkt
    expect((await state(none.eventId)).first_contact_status).toBeNull();
    expect(await state(revoked.eventId)).toEqual({ first_contact_status: "skipped", first_contact_note: "keine Einwilligung" });
  });

  it("in diesem Quartal schon Werbung bekommen: kein zweites Mal", async () => {
    const l = await lead(true);
    const now = new Date(l.createdAt.getTime() + 3 * HOUR);
    await serviceDb().from("marketing_sends").insert({ business_id: a.businessId, contact_id: l.contactId, quarter: quarterOf(now) }).throwOnError();
    const r = recorder();
    await run(now, r.sender);
    expect(r.log).toHaveLength(0);
    expect(await state(l.eventId)).toEqual({ first_contact_status: "skipped", first_contact_note: "in diesem Quartal schon angeschrieben" });
  });

  it("Versand schlägt fehl: als fehlgeschlagen vermerkt, Quartalsgrenze wieder frei", async () => {
    const l = await lead(true);
    const out = await run(new Date(l.createdAt.getTime() + 3 * HOUR), recorder(true).sender);
    expect(out.failed).toBe(1);
    expect(await state(l.eventId)).toEqual({ first_contact_status: "failed", first_contact_note: "WhatsApp nicht erreichbar" });
    expect((await serviceDb().from("marketing_sends").select("id").eq("contact_id", l.contactId)).data).toHaveLength(0);
  });

  it("Vorlage nicht freigegeben, ausgeschaltet oder nachts: es wird gewartet statt gesendet", async () => {
    const noTemplate = await lead(true, b);
    const r = recorder();
    await run(new Date(noTemplate.createdAt.getTime() + 3 * HOUR), r.sender);
    expect((await state(noTemplate.eventId)).first_contact_status).toBeNull();
    // nach einer Woche ist der Anlass vorbei
    await run(new Date(noTemplate.createdAt.getTime() + 8 * 24 * HOUR), r.sender);
    expect(await state(noTemplate.eventId)).toEqual({ first_contact_status: "skipped", first_contact_note: "nicht möglich (Vorlage, Kanal oder Budget)" });

    const off = await lead(true);
    await serviceDb().from("businesses").update({ lead_contact_after_minutes: null }).eq("id", a.businessId).throwOnError();
    await run(new Date(off.createdAt.getTime() + 3 * HOUR), r.sender);
    expect((await state(off.eventId)).first_contact_status).toBeNull();
    await serviceDb().from("businesses").update({ lead_contact_after_minutes: 120 }).eq("id", a.businessId).throwOnError();

    const night = new Date(off.createdAt.getTime() + 3 * HOUR);
    night.setUTCHours(1, 30, 0, 0);
    expect((await contactPendingLeads(serviceDb() as never, config, new Date(night.getTime() + 24 * HOUR), { sender: r.sender })).quiet_hours).toBe(1);
    expect(r.log).toHaveLength(0);
  });

  it("Funktionen nur für den Server; die Wartezeit ändert nur die Leitung über die App", async () => {
    const owner = await userDb(a.ownerEmail, TEST_PASSWORD);
    const l = await lead(true);
    expect((await owner.rpc("claim_lead_first_contact", { p_business_id: a.businessId, p_event_id: l.eventId, p_now: new Date().toISOString(), p_quarter: "2026-Q4" })).error).not.toBeNull();
    expect((await owner.rpc("complete_lead_first_contact", { p_business_id: a.businessId, p_event_id: l.eventId, p_ok: true, p_quarter: "2026-Q4", p_error: "" })).error).not.toBeNull();
    await owner.from("businesses").update({ lead_contact_after_minutes: 15 }).eq("id", a.businessId);
    expect((await serviceDb().from("businesses").select("lead_contact_after_minutes").eq("id", a.businessId).single()).data!.lead_contact_after_minutes).toBe(120);
    void randomUUID;
  });
});
