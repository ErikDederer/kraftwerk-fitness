import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDaysYmd, berlinToUtc, berlinYmd } from "@/lib/time";
import { anonDb, cleanupFixtures, createBusinessFixture, serviceDb, userDb, type BusinessFixture } from "../support/db";
import { send } from "../support/engine";

let a: BusinessFixture;
let b: BusinessFixture;

beforeAll(async () => {
  a = await createBusinessFixture("privacy-a");
  b = await createBusinessFixture("privacy-b");
  await serviceDb()
    .from("trainer_availability")
    .insert([1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ business_id: a.businessId, trainer_id: a.trainerId, weekday, start_time: "08:00", end_time: "20:00" })))
    .throwOnError();
});
afterAll(cleanupFixtures);

let phoneCounter = 900;
async function richContact() {
  const db = serviceDb();
  const phone = `+493023125${phoneCounter++}`;
  const { data: contact } = await db
    .from("contacts")
    .insert({ business_id: a.businessId, display_name: "Erika Beispiel", phone, source: "website", notes: "Notiz" })
    .select("id")
    .single()
    .throwOnError();
  const { data: conv } = await db.from("conversations").insert({ business_id: a.businessId, contact_id: contact.id }).select("id").single().throwOnError();
  await send(a.businessId, conv.id, "Was kostet eine Mitgliedschaft?");
  await send(a.businessId, conv.id, "Ja, schick mir den Link.");
  await send(a.businessId, conv.id, "Ja");
  const start = berlinToUtc(addDaysYmd(berlinYmd(new Date()), 2), "10:00");
  await db.rpc("book_appointment", {
    p_business_id: a.businessId, p_contact_id: contact.id, p_conversation_id: conv.id, p_trainer_id: a.trainerId,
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
  it("storniert Erinnerung; Team kann Einwilligung nicht direkt in die Tabelle schreiben", async () => {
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

describe("Einwilligung durch das Team erfassen", () => {
  async function plainContact(businessId = a.businessId) {
    const { data } = await serviceDb()
      .from("contacts")
      .insert({ business_id: businessId, display_name: "Eva Einwilligung", phone: `+493023125${phoneCounter++}`, source: "website" })
      .select("id")
      .single()
      .throwOnError();
    return data.id;
  }

  it("speichert Einwilligung mit Nachweis (wie, Notiz, Zeitpunkt, wer) und Audit", async () => {
    const contactId = await plainContact();
    const staff = await userDb(a.staffEmail);
    const before = Date.now();
    await staff.rpc("staff_grant_permission", { p_contact_id: contactId, p_kind: "marketing", p_method: "form", p_note: "Formular 12" }).throwOnError();
    const { data } = await serviceDb()
      .from("communication_permissions")
      .select("status, source, consent_method, consent_note, consent_at, updated_by")
      .eq("contact_id", contactId)
      .eq("kind", "marketing")
      .single();
    expect(data).toMatchObject({ status: "granted", source: "staff", consent_method: "form", consent_note: "Formular 12", updated_by: a.staffId });
    expect(new Date(data!.consent_at!).getTime()).toBeGreaterThanOrEqual(before - 5000);
    const { data: audit } = await serviceDb().from("audit_events").select("details").eq("entity_id", contactId).eq("action", "permission.granted");
    expect(audit?.[0]?.details).toEqual({ kind: "marketing", method: "form" });
    // Team sieht den Nachweis über RLS
    const seen = await staff.from("communication_permissions").select("consent_method, consent_at").eq("contact_id", contactId).single();
    expect(seen.data?.consent_method).toBe("form");
  });

  it("„Wie erhalten?“ ist Pflicht; „Anders“ braucht eine Notiz", async () => {
    const contactId = await plainContact();
    const staff = await userDb(a.staffEmail);
    expect((await staff.rpc("staff_grant_permission", { p_contact_id: contactId, p_kind: "followup", p_method: "", p_note: "" })).error).not.toBeNull();
    expect((await staff.rpc("staff_grant_permission", { p_contact_id: contactId, p_kind: "followup", p_method: "other", p_note: " " })).error).not.toBeNull();
    await staff.rpc("staff_grant_permission", { p_contact_id: contactId, p_kind: "followup", p_method: "other", p_note: "per Instagram" }).throwOnError();
  });

  it("nach Widerspruch erneut erfassbar; fremdes Studio, anonyme Nutzer und direkte Schreibzugriffe gesperrt", async () => {
    const contactId = await plainContact();
    const staff = await userDb(a.staffEmail);
    await staff.rpc("staff_revoke_permission", { p_contact_id: contactId, p_kind: "marketing" }).throwOnError();
    await staff.rpc("staff_grant_permission", { p_contact_id: contactId, p_kind: "marketing", p_method: "reception" }).throwOnError();
    const { data } = await serviceDb().from("communication_permissions").select("status").eq("contact_id", contactId).eq("kind", "marketing").single();
    expect(data?.status).toBe("granted");

    const foreign = await userDb(b.staffEmail);
    expect((await foreign.rpc("staff_grant_permission", { p_contact_id: contactId, p_kind: "marketing", p_method: "reception" })).error).not.toBeNull();
    const direct = await staff
      .from("communication_permissions")
      .insert({ business_id: a.businessId, contact_id: await plainContact(), kind: "marketing", status: "granted", source: "staff" })
      .select("id");
    expect(direct.error).not.toBeNull();
    expect((await anonDb().rpc("staff_grant_permission", { p_contact_id: contactId, p_kind: "marketing", p_method: "reception" })).error).not.toBeNull();
  });
});

describe("Aufbewahrung", () => {
  it("ohne Frist passiert nichts; mit Frist werden alte abgeschlossene Gespräche geleert", async () => {
    const db = serviceDb();
    const { conversationId } = await richContact();
    await db.from("conversations").update({ status: "closed", last_message_at: new Date(Date.now() - 40 * 86_400_000).toISOString() }).eq("id", conversationId);
    expect((await db.rpc("apply_retention", { p_business_id: a.businessId, p_now: new Date().toISOString() })).data).toBe(0);
    const owner = await userDb(a.ownerEmail);
    await owner.from("businesses").update({ retention_days_closed_conversations: 30 }).eq("id", a.businessId).throwOnError();
    expect((await db.rpc("apply_retention", { p_business_id: a.businessId, p_now: new Date().toISOString() })).data).toBeGreaterThan(0);
    const { data: msgs } = await db.from("messages").select("body").eq("conversation_id", conversationId);
    expect(msgs!.every((m) => m.body.startsWith("["))).toBe(true);
    await owner.from("businesses").update({ retention_days_closed_conversations: null }).eq("id", a.businessId).throwOnError();
  });

  it("Audit-Ereignisse enthalten keine Nachrichtentexte oder Telefonnummern", async () => {
    const { data } = await serviceDb().from("audit_events").select("details").eq("business_id", a.businessId);
    const s = JSON.stringify(data);
    expect(s).not.toContain("+49");
    expect(s).not.toContain("Mitgliedschaft?");
  });
});
