import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { quarterOf } from "@/domain/pricing";
import { getBusinessBilling, recordBudgetAlerts } from "@/server/billing/budget";
import { countAudience, persistImport, queueReactivationRecipients } from "@/server/campaigns/import";
import { runCampaignBatch } from "@/server/campaigns/runner";
import type { CampaignSender, TemplateMessage } from "@/server/campaigns/sender";
import { anonDb, cleanupFixtures, createBusinessFixture, serviceDb, userDb, type BusinessFixture } from "../support/db";
import { testConfig } from "../support/engine";

let a: BusinessFixture;
let b: BusinessFixture;
let templateId: string;
const config = { ...testConfig(), costs: { whatsappTemplateEur: 0.5 } };
const now = new Date();

function sender(log: TemplateMessage[], fail = false): CampaignSender {
  return {
    kind: "demo",
    async send(m) {
      if (fail) throw new Error("Netzwerk");
      log.push(m);
      return { externalId: `t:${log.length}` };
    },
  };
}

async function contact(businessId: string, name: string, phone: string | null, daysAgo: number, consent?: "granted" | "revoked") {
  const db = serviceDb();
  const { data } = await db
    .from("contacts")
    .insert({ business_id: businessId, display_name: name, phone, source: "import", last_visit_at: new Date(now.getTime() - daysAgo * 86_400_000).toISOString() })
    .select("id")
    .single()
    .throwOnError();
  if (consent) await db.from("communication_permissions").insert({ business_id: businessId, contact_id: data!.id, kind: "marketing", status: consent, source: "import" }).throwOnError();
  return data!.id;
}

async function campaign(businessId: string, tpl: string, name = "Test") {
  const { data } = await serviceDb()
    .from("campaigns")
    .insert({ business_id: businessId, name, kind: "reactivation", template_id: tpl, inactive_days: 60, batch_size: 2, status: "running" })
    .select("id")
    .single()
    .throwOnError();
  return data!.id;
}

const status = async (id: string) => (await serviceDb().from("campaigns").select("status").eq("id", id).single()).data!.status;

beforeAll(async () => {
  a = await createBusinessFixture("camp-a");
  b = await createBusinessFixture("camp-b");
  const db = serviceDb();
  await db.from("business_subscriptions").insert([
    { business_id: a.businessId, plan_code: "pro", status: "active" },
    { business_id: b.businessId, plan_code: "start", status: "active" },
  ]).throwOnError();
  const { data } = await db
    .from("message_templates")
    .insert({ business_id: a.businessId, name: "reaktivierung", body: "Hallo {{1}}, komm vorbei! STOPP = keine Nachrichten.", status: "approved" })
    .select("id")
    .single()
    .throwOnError();
  templateId = data!.id;
});
afterAll(cleanupFixtures);

describe("Kunden zurückholen: Tageslimit und Vorschau", () => {
  it("Vorschau zählt nur Berechtigte; Tageslimit begrenzt den Versand je Tag", async () => {
    const c = await createBusinessFixture("camp-c");
    const db = serviceDb();
    await db.from("business_subscriptions").insert({ business_id: c.businessId, plan_code: "pro", status: "active" }).throwOnError();
    const { data: tpl } = await db
      .from("message_templates")
      .insert({ business_id: c.businessId, name: "zurueck", body: "Hallo {{1}}! STOPP = keine Nachrichten.", status: "approved" })
      .select("id")
      .single()
      .throwOnError();
    for (const [i, name] of ["Kai", "Lou", "Mo"].entries()) await contact(c.businessId, name, `+49170000010${i}`, 90, "granted");
    await contact(c.businessId, "Ohne Einwilligung", "+491700000109", 90);
    const quarter = quarterOf(now);

    expect(await countAudience(db as never, c.businessId, { kind: "reactivation", inactiveDays: 60, quarter }, now)).toEqual({ eligible: 3, blockedThisQuarter: 0, withoutConsent: 1 });

    const { data: camp } = await db
      .from("campaigns")
      .insert({ business_id: c.businessId, name: "Limit", kind: "reactivation", template_id: tpl!.id, inactive_days: 60, batch_size: 20, daily_limit: 2, status: "running" })
      .select("id")
      .single()
      .throwOnError();
    expect(await queueReactivationRecipients(db as never, c.businessId, camp!.id, 60, now)).toBe(3);
    const log: TemplateMessage[] = [];
    expect((await runCampaignBatch(db as never, config, c.businessId, camp!.id, now, sender(log))).sent).toBe(2);
    // Gleicher Tag: Limit erreicht, nichts mehr – Kampagne läuft morgen weiter
    expect((await runCampaignBatch(db as never, config, c.businessId, camp!.id, now, sender(log))).sent).toBe(0);
    expect(await status(camp!.id)).toBe("running");
    expect(await countAudience(db as never, c.businessId, { kind: "reactivation", inactiveDays: 60, quarter }, now)).toMatchObject({ eligible: 1, blockedThisQuarter: 2 });
  });

  it("Tageslimit außerhalb 1–1000 wird von der Datenbank abgelehnt", async () => {
    const { error } = await serviceDb()
      .from("campaigns")
      .insert({ business_id: a.businessId, name: "x", kind: "reactivation", template_id: templateId, daily_limit: 0 });
    expect(error?.code).toBe("23514");
  });
});

describe("Reaktivierung", () => {
  it("nur Einwilligung + inaktiv + Telefonnummer; kleine Pakete; Abmeldung wird übersprungen", async () => {
    await contact(a.businessId, "Eva Eins", "+491700000001", 90, "granted");
    await contact(a.businessId, "Fred Zwei", "+491700000002", 120, "granted");
    await contact(a.businessId, "Gina Drei", "+491700000003", 200, "granted");
    await contact(a.businessId, "Hans Aktiv", "+491700000004", 10, "granted"); // zu kürzlich da
    await contact(a.businessId, "Ida Ohne", "+491700000005", 90); // keine Einwilligung
    const revokedId = await contact(a.businessId, "Jan Ab", "+491700000006", 90, "granted");

    const id = await campaign(a.businessId, templateId);
    expect(await queueReactivationRecipients(serviceDb() as never, a.businessId, id, 60, now)).toBe(4);
    // Abmeldung NACH dem Vormerken – muss trotzdem greifen
    await serviceDb().from("communication_permissions").update({ status: "revoked", source: "chat_opt_out" }).eq("contact_id", revokedId).throwOnError();

    const log: TemplateMessage[] = [];
    const r1 = await runCampaignBatch(serviceDb() as never, config, a.businessId, id, now, sender(log));
    expect(r1.sent).toBe(2); // Paketgröße 2
    const r2 = await runCampaignBatch(serviceDb() as never, config, a.businessId, id, now, sender(log));
    expect(r2.sent).toBe(1);
    expect(await status(id)).toBe("completed");
    expect(log.map((m) => m.displayName).sort()).toEqual(["Eva Eins", "Fred Zwei", "Gina Drei"]);
    expect(log[0].rendered).toMatch(/^Hallo (Eva|Fred|Gina), komm vorbei!/);
    const { data: skipped } = await serviceDb().from("campaign_recipients").select("skip_reason").eq("campaign_id", id).eq("status", "skipped");
    expect(skipped?.map((s) => s.skip_reason)).toEqual(["abgemeldet"]);
  });

  it("höchstens eine Marketing-Nachricht pro Person und Quartal – auch über Kampagnen hinweg", async () => {
    const id = await campaign(a.businessId, templateId, "Zweite");
    await queueReactivationRecipients(serviceDb() as never, a.businessId, id, 60, now);
    const log: TemplateMessage[] = [];
    while ((await status(id)) === "running") await runCampaignBatch(serviceDb() as never, config, a.businessId, id, now, sender(log));
    expect(log).toHaveLength(0);
    const { data } = await serviceDb().from("campaign_recipients").select("skip_reason").eq("campaign_id", id);
    expect(new Set(data?.map((d) => d.skip_reason))).toEqual(new Set(["bereits kontaktiert in diesem Quartal"]));
    const { count } = await serviceDb().from("marketing_sends").select("id", { count: "exact", head: true }).eq("business_id", a.businessId).eq("quarter", quarterOf(now));
    expect(count).toBe(3);
  });

  it("Fehler beim Versand gibt die Quartalssperre wieder frei", async () => {
    await contact(a.businessId, "Kai Fehler", "+491700000007", 90, "granted");
    const id = await campaign(a.businessId, templateId, "Fehler");
    await queueReactivationRecipients(serviceDb() as never, a.businessId, id, 60, now);
    await runCampaignBatch(serviceDb() as never, config, a.businessId, id, now, sender([], true));
    const { data } = await serviceDb().from("campaign_recipients").select("status").eq("campaign_id", id).eq("status", "failed");
    expect(data).toHaveLength(1);
    const { count } = await serviceDb().from("marketing_sends").select("id", { count: "exact", head: true }).eq("campaign_id", id);
    expect(count).toBe(0);
  });

  it("Tarif ohne Kampagnen → pausiert", async () => {
    const { data: tpl } = await serviceDb().from("message_templates").insert({ business_id: b.businessId, name: "x", body: "Hallo STOPP", status: "approved" }).select("id").single().throwOnError();
    const id = await campaign(b.businessId, tpl!.id);
    await runCampaignBatch(serviceDb() as never, config, b.businessId, id, now, sender([]));
    expect(await status(id)).toBe("paused");
  });
});

describe("Budget", () => {
  it("Warnungen einmal je Schwelle; „stoppen“ pausiert Marketing, „nach Verbrauch“ sendet weiter", async () => {
    const db = serviceDb();
    // Pro: 150 € inklusive → 160 € verbraucht
    await db.from("usage_events").insert({ business_id: a.businessId, kind: "model_call", units: 1, cost_eur: 160 }).throwOnError();
    const billing = await getBusinessBilling(db as never, a.businessId, now);
    expect(billing.budget).toMatchObject({ budgetEur: 150, thresholds: [80, 100], marketingAllowed: false });
    expect(await recordBudgetAlerts(db as never, a.businessId, billing)).toBe(2);
    expect(await recordBudgetAlerts(db as never, a.businessId, billing)).toBe(0);

    await contact(a.businessId, "Lou Budget", "+491700000008", 90, "granted");
    const id = await campaign(a.businessId, templateId, "Budget");
    await queueReactivationRecipients(db as never, a.businessId, id, 60, now);
    await runCampaignBatch(db as never, config, a.businessId, id, now, sender([]));
    expect(await status(id)).toBe("paused_budget");

    await db.from("business_subscriptions").update({ overage_policy: "pay_as_you_go" }).eq("business_id", a.businessId).throwOnError();
    await db.from("campaigns").update({ status: "running" }).eq("id", id).throwOnError();
    const log: TemplateMessage[] = [];
    await runCampaignBatch(db as never, config, a.businessId, id, now, sender(log));
    // „Kai Fehler“ ist nach dem fehlgeschlagenen Versand wieder zulässig
    expect(log.map((m) => m.displayName).sort()).toEqual(["Kai Fehler", "Lou Budget"]);
    const { data: cost } = await db.from("usage_events").select("cost_eur").eq("business_id", a.businessId).eq("kind", "whatsapp_template");
    expect(cost?.map((c) => Number(c.cost_eur))).toContain(0.5);
  });
});

describe("Import", () => {
  it("legt Kontakte an, speichert Einwilligung mit Nachweis und überschreibt keine Abmeldung", async () => {
    const revoked = await contact(b.businessId, "Alt Abgemeldet", "+491709999001", 30, "revoked");
    const summary = await persistImport(serviceDb() as never, b.businessId, [
      { line: 2, name: "Neu Ja", phone: "+491709999002", marketingConsent: true, consentAt: new Date("2026-01-01"), lastVisitAt: null, lifecycle: "member" },
      { line: 3, name: "Neu Nein", phone: "+491709999003", marketingConsent: false, consentAt: null, lastVisitAt: null, lifecycle: "lead" },
      { line: 4, name: "Alt Abgemeldet", phone: "+491709999001", marketingConsent: true, consentAt: null, lastVisitAt: new Date("2026-05-01"), lifecycle: "member" },
    ], "liste.xlsx", b.ownerId);
    expect(summary).toMatchObject({ created: 2, updated: 1, consentGranted: 1, consentKeptRevoked: 1 });
    const { data: perm } = await serviceDb().from("communication_permissions").select("status").eq("contact_id", revoked).eq("kind", "marketing").single();
    expect(perm?.status).toBe("revoked");
    const { data: granted } = await serviceDb().from("communication_permissions").select("consent_note, source").eq("business_id", b.businessId).eq("status", "granted").single();
    expect(granted).toEqual({ consent_note: "Import „liste.xlsx“, Zeile 2", source: "import" });
  });
});

describe("RLS: Tarife, Abos, Kampagnen", () => {
  it("Tarife sind öffentlich lesbar, aber nicht änderbar", async () => {
    const { data } = await anonDb().from("plans").select("code, monthly_price_cents, included_budget_cents").order("sort");
    expect(data).toEqual([
      { code: "start", monthly_price_cents: 24900, included_budget_cents: 6000 },
      { code: "pro", monthly_price_cents: 44900, included_budget_cents: 15000 },
    ]);
    const owner = await userDb(a.ownerEmail);
    const { data: upd } = await owner.from("plans").update({ monthly_price_cents: 1 }).eq("code", "pro").select("code");
    expect(upd ?? []).toHaveLength(0);
  });

  it("Inhaber·in darf die Budgetregel ändern, aber nicht den Tarif; Team gar nichts", async () => {
    const owner = await userDb(a.ownerEmail);
    const ok = await owner.from("business_subscriptions").update({ overage_policy: "stop_marketing" }).eq("business_id", a.businessId).select("business_id");
    expect(ok.data).toHaveLength(1);
    expect((await owner.from("business_subscriptions").update({ plan_code: "start" }).eq("business_id", a.businessId)).error).not.toBeNull();
    const staff = await userDb(a.staffEmail);
    const { data } = await staff.from("business_subscriptions").update({ overage_policy: "pay_as_you_go" }).eq("business_id", a.businessId).select("business_id");
    expect(data ?? []).toHaveLength(0);
  });

  it("Empfänger und Versandprotokoll nur für Inhaber·in/Admin; Kampagnen nicht direkt anlegbar; fremdes Studio unsichtbar", async () => {
    const staff = await userDb(a.staffEmail);
    expect((await staff.from("campaign_recipients").select("id")).data ?? []).toHaveLength(0);
    expect((await staff.from("marketing_sends").select("id")).data ?? []).toHaveLength(0);
    expect(((await staff.from("campaigns").select("id")).data ?? []).length).toBeGreaterThan(0);
    const owner = await userDb(a.ownerEmail);
    expect(((await owner.from("campaign_recipients").select("id")).data ?? []).length).toBeGreaterThan(0);
    const ins = await owner.from("campaigns").insert({ business_id: a.businessId, name: "x", kind: "reactivation", template_id: templateId });
    expect(ins.error).not.toBeNull();
    const ownerB = await userDb(b.ownerEmail);
    expect((await ownerB.from("campaigns").select("id").eq("business_id", a.businessId)).data ?? []).toHaveLength(0);
    expect((await ownerB.from("budget_alerts").select("id").eq("business_id", a.businessId)).data ?? []).toHaveLength(0);
  });

  it("Kampagnenfunktionen sind für Nutzer gesperrt", async () => {
    const owner = await userDb(a.ownerEmail);
    const { error } = await owner.rpc("campaign_claim_batch", { p_business_id: a.businessId, p_campaign_id: a.businessId, p_quarter: "2026-Q4", p_limit: 5 });
    expect(error).not.toBeNull();
  });
});

describe("Kampagnen-Nachricht im Gespräch", () => {
  it("erscheint als „Kampagne“, Status „Wartet auf Antwort“; Antwort gibt das Gespräch an die Assistentin", async () => {
    const { createDemoSender } = await import("@/server/campaigns/sender");
    const db = serviceDb();
    const id = await contact(a.businessId, "Wanda Wartet", "+493023125901", 120, "granted");
    await createDemoSender(db).send({
      businessId: a.businessId,
      contactId: id,
      displayName: "Wanda Wartet",
      phone: "+493023125901",
      chatwootContactId: null,
      template: { name: "reaktivierung", language: "de", category: "marketing", body: "Hallo {{1}}" },
      params: ["Wanda"],
      rendered: "Hallo Wanda, wir vermissen dich!",
    });
    const { data: conv } = await db.from("conversations").select("id, status").eq("contact_id", id).single().throwOnError();
    expect(conv.status).toBe("awaiting_reply");
    const { data: msgs } = await db.from("messages").select("role, meta, delivery_status").eq("conversation_id", conv.id);
    expect(msgs).toHaveLength(1);
    expect(msgs![0]).toMatchObject({ role: "assistant", meta: { kind: "campaign", template: "reaktivierung" }, delivery_status: "local" });

    const { data: r } = await db.rpc("channel_record_customer_message", {
      p_business_id: a.businessId,
      p_conversation_id: conv.id,
      p_body: "Ja, gern wieder!",
      p_provider: "simulator",
      p_external_id: `camp-reply:${conv.id}`,
    });
    expect(r?.[0]?.status).toBe("ai_active");
    const { data: sys } = await db.from("messages").select("body").eq("conversation_id", conv.id).eq("role", "system");
    expect(sys ?? []).toHaveLength(0);
  });

  it("ein vom Team betreutes Gespräch bleibt beim Team", async () => {
    const db = serviceDb();
    const id = await contact(a.businessId, "Theo Team", "+493023125902", 120, "granted");
    const { data: conv } = await db.from("conversations").insert({ business_id: a.businessId, contact_id: id, status: "team_active" }).select("id").single().throwOnError();
    await db.rpc("campaign_record_message", { p_business_id: a.businessId, p_contact_id: id, p_body: "Hallo Theo", p_template: "reaktivierung", p_simulated: true }).throwOnError();
    const { data } = await db.from("conversations").select("status").eq("id", conv.id).single();
    expect(data?.status).toBe("team_active");
  });

  it("Nutzer können Kampagnen-Nachrichten nicht selbst anlegen", async () => {
    const staff = await userDb(a.staffEmail);
    const r = await staff.rpc("campaign_record_message", { p_business_id: a.businessId, p_contact_id: a.contactId, p_body: "x", p_template: "x", p_simulated: true });
    expect(r.error).not.toBeNull();
  });
});
