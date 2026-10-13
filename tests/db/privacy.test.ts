import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDaysYmd, berlinToUtc, berlinYmd } from "@/lib/time";
import { cleanupFixtures, createStudioFixture, serviceDb, userDb, type StudioFixture } from "../support/db";
import { send } from "../support/engine";

let a: StudioFixture;
let b: StudioFixture;

beforeAll(async () => {
  a = await createStudioFixture("privacy-a");
  b = await createStudioFixture("privacy-b");
  await serviceDb()
    .from("trainer_availability")
    .insert([1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ studio_id: a.studioId, trainer_id: a.trainerId, weekday, start_time: "08:00", end_time: "20:00" })))
    .throwOnError();
});
afterAll(cleanupFixtures);

let phoneCounter = 900;
async function richContact() {
  const db = serviceDb();
  const phone = `+493023125${phoneCounter++}`;
  const { data: contact } = await db
    .from("contacts")
    .insert({ studio_id: a.studioId, display_name: "Erika Beispiel", phone, source: "website", notes: "Notiz" })
    .select("id")
    .single()
    .throwOnError();
  const { data: conv } = await db.from("conversations").insert({ studio_id: a.studioId, contact_id: contact.id }).select("id").single().throwOnError();
  await send(a.studioId, conv.id, "Was kostet eine Mitgliedschaft?");
  await send(a.studioId, conv.id, "Ja, schick mir den Link.");
  await send(a.studioId, conv.id, "Ja");
  const start = berlinToUtc(addDaysYmd(berlinYmd(new Date()), 2), "10:00");
  await db.rpc("book_appointment", {
    p_studio_id: a.studioId, p_contact_id: contact.id, p_conversation_id: conv.id, p_trainer_id: a.trainerId,
    p_service_id: a.serviceId, p_starts_at: start.toISOString(), p_idempotency_key: `priv:${contact.id}`, p_created_by: "staff",
  });
  return { contactId: contact.id, conversationId: conv.id };
}

describe("Export (Auskunft)", () => {
  it("Inhaber·in exportiert alle Daten; Team und fremdes Studio nicht", async () => {
    const { contactId } = await richContact();
    const owner = await userDb(a.ownerEmail);
    const { data, error } = await owner.rpc("staff_export_contact", { p_contact_id: contactId });
    expect(error).toBeNull();
    const exp = data as { contact: { phone: string }; conversations: { messages: unknown[] }[]; appointments: unknown[]; membership: { status: string } };
    expect(exp.contact.phone).toMatch(/^\+4930231259\d\d$/);
    expect(exp.conversations[0].messages.length).toBeGreaterThan(3);
    expect(exp.appointments).toHaveLength(1);
    expect(exp.membership.status).toBe("sent");

    expect((await (await userDb(a.staffEmail)).rpc("staff_export_contact", { p_contact_id: contactId })).error).not.toBeNull();
    expect((await (await userDb(b.ownerEmail)).rpc("staff_export_contact", { p_contact_id: contactId })).error).not.toBeNull();

    const { data: audit } = await serviceDb().from("audit_events").select("details").eq("action", "contact.exported").eq("entity_id", contactId);
    expect(audit).toHaveLength(1);
    expect(JSON.stringify(audit)).not.toContain("+49");
  });
});

describe("Anonymisierung (Löschung)", () => {
  it("entfernt Identität und Inhalte, sagt Termine ab, storniert Erinnerungen, entwertet Link", async () => {
    const { contactId, conversationId } = await richContact();
    const db = serviceDb();
    const { data: before } = await db.from("membership_flows").select("token").eq("contact_id", contactId).single();

    expect((await (await userDb(a.staffEmail)).rpc("staff_anonymize_contact", { p_contact_id: contactId })).error).not.toBeNull();
    expect((await (await userDb(b.ownerEmail)).rpc("staff_anonymize_contact", { p_contact_id: contactId })).error).not.toBeNull();
    await (await userDb(a.ownerEmail)).rpc("staff_anonymize_contact", { p_contact_id: contactId }).throwOnError();

    const { data: c } = await db.from("contacts").select("*").eq("id", contactId).single();
    expect(c).toMatchObject({ display_name: "Gelöschter Kontakt", phone: null, notes: "" });
    const { data: msgs } = await db.from("messages").select("body").eq("conversation_id", conversationId);
    expect(msgs!.every((m) => m.body === "[gelöscht]")).toBe(true);
    const { data: appts } = await db.from("appointments").select("status").eq("contact_id", contactId);
    expect(appts!.every((x) => x.status === "cancelled")).toBe(true);
    const { data: fu } = await db.from("scheduled_followups").select("status").eq("contact_id", contactId);
    expect(fu!.every((x) => x.status === "cancelled")).toBe(true);
    const { data: after } = await db.from("membership_flows").select("token").eq("contact_id", contactId).single();
    expect(after!.token).not.toBe(before!.token);
    expect((await db.rpc("membership_record_event", { p_token: before!.token, p_event: "completed", p_external_id: "late" })).data).toBe("not_found");
  });
});

describe("Widerspruch durch das Team", () => {
  it("storniert Erinnerung; Team kann keine Einwilligung erteilen", async () => {
    const { contactId } = await richContact();
    const staff = await userDb(a.staffEmail);
    await staff.rpc("staff_revoke_permission", { p_contact_id: contactId, p_kind: "followup" }).throwOnError();
    const { data: fu } = await serviceDb().from("scheduled_followups").select("status").eq("contact_id", contactId).single();
    expect(fu!.status).toBe("cancelled");
    const direct = await staff.from("communication_permissions").update({ status: "granted" }).eq("contact_id", contactId).select("id");
    expect(direct.error !== null || (direct.data ?? []).length === 0).toBe(true);
    expect((await (await userDb(b.staffEmail)).rpc("staff_revoke_permission", { p_contact_id: contactId, p_kind: "marketing" })).error).not.toBeNull();
  });
});

describe("Aufbewahrung", () => {
  it("ohne Frist passiert nichts; mit Frist werden alte abgeschlossene Gespräche geleert", async () => {
    const db = serviceDb();
    const { conversationId } = await richContact();
    await db.from("conversations").update({ status: "closed", last_message_at: new Date(Date.now() - 40 * 86_400_000).toISOString() }).eq("id", conversationId);
    expect((await db.rpc("apply_retention", { p_studio_id: a.studioId, p_now: new Date().toISOString() })).data).toBe(0);
    const owner = await userDb(a.ownerEmail);
    await owner.from("studios").update({ retention_days_closed_conversations: 30 }).eq("id", a.studioId).throwOnError();
    expect((await db.rpc("apply_retention", { p_studio_id: a.studioId, p_now: new Date().toISOString() })).data).toBeGreaterThan(0);
    const { data: msgs } = await db.from("messages").select("body").eq("conversation_id", conversationId);
    expect(msgs!.every((m) => m.body.startsWith("["))).toBe(true);
    await owner.from("studios").update({ retention_days_closed_conversations: null }).eq("id", a.studioId).throwOnError();
  });

  it("Audit-Ereignisse enthalten keine Nachrichtentexte oder Telefonnummern", async () => {
    const { data } = await serviceDb().from("audit_events").select("details").eq("studio_id", a.studioId);
    const s = JSON.stringify(data);
    expect(s).not.toContain("+49");
    expect(s).not.toContain("Mitgliedschaft?");
  });
});
