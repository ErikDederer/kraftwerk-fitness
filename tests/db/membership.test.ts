import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { processDueFollowups } from "@/server/followups";
import { cleanupFixtures, createBusinessFixture, serviceDb, userDb, type BusinessFixture } from "../support/db";
import { conversation, messagesOf, send } from "../support/engine";

let a: BusinessFixture;
const DAY = 86_400_000;

beforeAll(async () => {
  a = await createBusinessFixture("membership");
});
afterAll(cleanupFixtures);

async function newConversation() {
  const db = serviceDb();
  const { data: contact } = await db.from("contacts").insert({ business_id: a.businessId, display_name: "Mitglied in spe", source: "instagram_form" }).select("id").single().throwOnError();
  const { data: conv } = await db.from("conversations").insert({ business_id: a.businessId, contact_id: contact.id }).select("id").single().throwOnError();
  return { contactId: contact.id, conversationId: conv.id };
}

/** Preisfrage → Link → Einwilligung in die Erinnerung */
async function throughConsent(conversationId: string) {
  await send(a.businessId, conversationId, "Was kostet eine Mitgliedschaft?");
  const price = (await messagesOf(conversationId)).at(-1)!.body;
  expect(price).toContain("Test 10 €"); // ausschließlich aus dem Wissen
  expect(price).toContain("Link zur Online-Anmeldung");
  await send(a.businessId, conversationId, "Ja, schick mir den Link.");
  const msgs = await messagesOf(conversationId);
  const link = msgs.find((m) => m.body.includes("/mitgliedschaft/"))!;
  expect(link.body).toMatch(/http:\/\/localhost:3000\/mitgliedschaft\/[0-9a-f]{48}/);
  expect(msgs.at(-1)!.body).toContain("Darf ich dich in 24 Stunden");
  expect(await send(a.businessId, conversationId, "Ja")).toBe("followup_consent");
  return link.body.match(/[0-9a-f]{48}/)![0];
}

async function reminder(contactId: string) {
  const { data } = await serviceDb().from("scheduled_followups").select("status, status_reason, sent_at").eq("contact_id", contactId).single();
  return data!;
}

const later = () => new Date(Date.now() + DAY + 60_000);
const run = () => processDueFollowups(serviceDb() as never, a.businessId, later());

describe("B: Mitgliedschaft und genau eine Erinnerung", () => {
  it("Link gesendet ≠ abgeschlossen; Öffnen ändert den Status nicht", async () => {
    const { contactId, conversationId } = await newConversation();
    const token = await throughConsent(conversationId);
    const db = serviceDb();
    expect((await db.from("membership_flows").select("status").eq("contact_id", contactId).single()).data?.status).toBe("sent");
    await db.rpc("membership_record_event", { p_token: token, p_event: "opened", p_external_id: `open:${token}` });
    const flow = (await db.from("membership_flows").select("status, opened_at").eq("contact_id", contactId).single()).data!;
    expect(flow.status).toBe("sent");
    expect(flow.opened_at).not.toBeNull();
    // Statusfrage behauptet nicht, dass nicht abgeschlossen wurde
    await send(a.businessId, conversationId, "Hat das mit meiner Anmeldung geklappt? Status?");
    const answer = (await messagesOf(conversationId)).at(-1)!.body;
    expect(answer).toContain("Bestätigung über einen Abschluss liegt uns bisher nicht vor");
  });

  it("Abschluss → Mitglied, Erinnerung storniert; doppeltes Ereignis ohne Wirkung", async () => {
    const { contactId, conversationId } = await newConversation();
    const token = await throughConsent(conversationId);
    expect((await reminder(contactId)).status).toBe("scheduled");
    const db = serviceDb();
    expect((await db.rpc("membership_record_event", { p_token: token, p_event: "completed", p_external_id: "evt-1-" + token })).data).toBe("ok");
    expect((await db.rpc("membership_record_event", { p_token: token, p_event: "completed", p_external_id: "evt-1-" + token })).data).toBe("duplicate");
    expect((await db.from("contacts").select("lifecycle").eq("id", contactId).single()).data?.lifecycle).toBe("member");
    expect(await reminder(contactId)).toMatchObject({ status: "cancelled", status_reason: "Anmeldung abgeschlossen" });
    const { data: audit } = await db.from("audit_events").select("id").eq("action", "membership.completed").eq("business_id", a.businessId);
    const before = audit!.length;
    await db.rpc("membership_record_event", { p_token: token, p_event: "completed", p_external_id: "evt-2-" + token });
    const { data: audit2 } = await db.from("audit_events").select("id").eq("action", "membership.completed").eq("business_id", a.businessId);
    expect(audit2!.length).toBe(before); // zweite Rückmeldung (neue ID) ändert nichts mehr
    await run();
    expect((await reminder(contactId)).status).toBe("cancelled");
    expect((await messagesOf(conversationId)).some((m) => (m.meta as { kind?: string }).kind === "followup")).toBe(false);
  });

  it("ohne Abschluss: genau eine Erinnerung, erneutes Ausführen sendet nichts", async () => {
    const { contactId, conversationId } = await newConversation();
    await throughConsent(conversationId);
    // vor Fälligkeit nichts
    expect((await processDueFollowups(serviceDb() as never, a.businessId, new Date())).sent).toBe(0);
    const first = await run();
    expect(first.sent).toBeGreaterThanOrEqual(1);
    expect((await reminder(contactId)).status).toBe("sent");
    const reminders = (await messagesOf(conversationId)).filter((m) => (m.meta as { kind?: string }).kind === "followup");
    expect(reminders).toHaveLength(1);
    expect(reminders[0].body).not.toMatch(/nicht abgeschlossen|noch nicht angemeldet/);
    await run();
    await run();
    expect((await messagesOf(conversationId)).filter((m) => (m.meta as { kind?: string }).kind === "followup")).toHaveLength(1);
  });

  it("Abmeldung storniert die Erinnerung", async () => {
    const { contactId, conversationId } = await newConversation();
    await throughConsent(conversationId);
    await send(a.businessId, conversationId, "Bitte keine weiteren Nachrichten.");
    expect((await reminder(contactId)).status).toBe("cancelled");
    await run();
    expect((await reminder(contactId)).status).toBe("cancelled");
  });

  it("Übergabe an das Team pausiert die Erinnerung; nach Rückgabe wird sie gesendet", async () => {
    const { contactId, conversationId } = await newConversation();
    await throughConsent(conversationId);
    await send(a.businessId, conversationId, "Ich möchte mit einem Mitarbeiter sprechen.");
    expect((await run()).paused).toBeGreaterThanOrEqual(1);
    expect((await reminder(contactId)).status).toBe("scheduled");
    const staff = await userDb(a.staffEmail);
    await staff.rpc("staff_take_over", { p_conversation_id: conversationId }).throwOnError();
    await run();
    expect((await reminder(contactId)).status).toBe("scheduled");
    await staff.rpc("staff_return_to_ai", { p_conversation_id: conversationId }).throwOnError();
    await run();
    expect((await reminder(contactId)).status).toBe("sent");
  });

  it("unbekannter Status: keine automatische Erinnerung, Prüfung durch das Team", async () => {
    const { contactId, conversationId } = await newConversation();
    const token = await throughConsent(conversationId);
    await serviceDb().rpc("membership_record_event", { p_token: token, p_event: "unknown", p_external_id: "unk-" + token });
    await run();
    expect(await reminder(contactId)).toMatchObject({ status: "skipped", sent_at: null });
    expect((await conversation(conversationId)).status).toBe("team_required");
    const msgs = await messagesOf(conversationId);
    expect(msgs.some((m) => (m.meta as { kind?: string }).kind === "followup")).toBe(false);
  });

  it("ohne Einwilligung keine Erinnerung; „Nein“ wird respektiert", async () => {
    const { contactId, conversationId } = await newConversation();
    await send(a.businessId, conversationId, "Was kostet eine Mitgliedschaft?");
    await send(a.businessId, conversationId, "Ja, schick mir den Link.");
    expect(await send(a.businessId, conversationId, "Nein")).toBe("followup_consent");
    const { data } = await serviceDb().from("scheduled_followups").select("id").eq("contact_id", contactId);
    expect(data ?? []).toHaveLength(0);
  });

  it("nach früherer Abmeldung wird keine Einwilligung erfragt", async () => {
    const { conversationId } = await newConversation();
    await send(a.businessId, conversationId, "Bitte keine weiteren Nachrichten.");
    await send(a.businessId, conversationId, "Was kostet eine Mitgliedschaft?");
    await send(a.businessId, conversationId, "Ja, schick mir den Link.");
    const last = (await messagesOf(conversationId)).at(-1)!.body;
    expect(last).not.toContain("Darf ich dich in 24 Stunden");
  });

  it("Team kann Abschluss bestätigen, aber nur im eigenen Studio", async () => {
    const b = await createBusinessFixture("membership-b");
    const { contactId, conversationId } = await newConversation();
    await throughConsent(conversationId);
    const { data: flow } = await serviceDb().from("membership_flows").select("id").eq("contact_id", contactId).single();
    const foreign = await userDb(b.staffEmail);
    expect((await foreign.rpc("staff_confirm_membership", { p_flow_id: flow!.id })).error).not.toBeNull();
    const staff = await userDb(a.staffEmail);
    await staff.rpc("staff_confirm_membership", { p_flow_id: flow!.id }).throwOnError();
    expect((await reminder(contactId)).status).toBe("cancelled");
  });

  it("öffentliche Ereignisfunktion ist für angemeldete Nutzer nicht aufrufbar", async () => {
    const staff = await userDb(a.staffEmail);
    const r = await staff.rpc("membership_record_event", { p_token: "x".repeat(48), p_event: "completed", p_external_id: "x" });
    expect(r.error).not.toBeNull();
  });
});
