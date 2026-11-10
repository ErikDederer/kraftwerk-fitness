import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { availableTools } from "@/tools/conversation";
import { anonDb, cleanupFixtures, createBusinessFixture, serviceDb, userDb, type BusinessFixture, type TestDb } from "../support/db";
import { messagesOf, send } from "../support/engine";

/**
 * Aufgabe 34: Lead-Modus (Anfragen statt Kalender) und externer Buchungslink.
 * a = Handwerksbetrieb (Lead), b = fremder Betrieb, c = Salon mit eigener Buchungssoftware.
 */

let a: BusinessFixture;
let b: BusinessFixture;
let c: BusinessFixture;
let staffA: TestDb;
let ownerA: TestDb;
let staffB: TestDb;

async function newConversation(fx: BusinessFixture, contact: { name: string; phone?: string; test?: boolean }) {
  const db = serviceDb();
  const { data: ct } = await db
    .from("contacts")
    .insert({ business_id: fx.businessId, display_name: contact.name, phone: contact.phone ?? null, source: contact.phone ? "whatsapp_link" : "website", is_test: contact.test ?? false })
    .select("id")
    .single()
    .throwOnError();
  const { data: conv } = await db.from("conversations").insert({ business_id: fx.businessId, contact_id: ct!.id }).select("id").single().throwOnError();
  return { contactId: ct!.id, conversationId: conv!.id };
}

const last = async (conversationId: string) => (await messagesOf(conversationId)).at(-1)!.body;
const inquiriesOf = async (contactId: string) =>
  (await serviceDb().from("inquiries").select("id, fields, status, is_test, conversation_id").eq("contact_id", contactId).order("created_at")).data ?? [];

beforeAll(async () => {
  a = await createBusinessFixture("lead-a");
  b = await createBusinessFixture("lead-b");
  c = await createBusinessFixture("lead-c");
  const db = serviceDb();
  await db.from("businesses").update({ branch_code: "handwerk" }).in("id", [a.businessId, b.businessId]).throwOnError();
  await db.from("businesses").update({ branch_code: "friseur", external_booking_url: "https://buchung.example.test/salon" }).eq("id", c.businessId).throwOnError();
  await db.from("knowledge_items").insert({ business_id: a.businessId, key: "emergency", title: "Notdienst", content: "Notdienst rund um die Uhr (Test)." }).throwOnError();
  staffA = await userDb(a.staffEmail);
  ownerA = await userDb(a.ownerEmail);
  staffB = await userDb(b.staffEmail);
});

afterAll(cleanupFixtures);

describe("Werkzeuge je Betrieb", () => {
  it("Lead: Anfragen statt Kalender; externer Link: Link statt Kalender; sonst Kalender", () => {
    const lead = availableTools({ bookingModel: "lead", membershipFlow: false });
    expect(lead).toContain("create_inquiry");
    expect(lead).not.toContain("find_availability");
    expect(lead).not.toContain("get_booking_link");
    const external = availableTools({ bookingModel: "slot", membershipFlow: false, externalBooking: true });
    expect(external).toContain("get_booking_link");
    expect(external).not.toContain("create_booking");
    expect(external).not.toContain("create_inquiry");
    const slot = availableTools({ bookingModel: "slot", membershipFlow: false });
    expect(slot).toEqual(expect.arrayContaining(["find_availability", "select_slot", "create_booking"]));
    expect(slot).not.toContain("create_inquiry");
    expect(slot).not.toContain("get_booking_link");
  });
});

describe("Anfrage im Chat (Handwerk)", () => {
  it("Anliegen → Name → Erreichbarkeit → Anfrage entsteht mit allen Angaben", async () => {
    const { contactId, conversationId } = await newConversation(a, { name: "Besucher 4711" });
    await send(a.businessId, conversationId, "Unsere Heizung macht komische Geräusche.");
    expect(await last(conversationId)).toMatch(/gebe ich gern an unser Team weiter[\s\S]*Wie heißt du\?/);
    expect(await inquiriesOf(contactId)).toHaveLength(0);

    await send(a.businessId, conversationId, "Ich heiße Paula Beispiel");
    expect(await last(conversationId)).toMatch(/Danke, Paula![\s\S]*Telefonnummer oder E-Mail/);

    // Keine Telefonnummer/E-Mail → noch einmal fragen, nichts anlegen
    await send(a.businessId, conversationId, "am besten nachmittags");
    expect(await last(conversationId)).toMatch(/sieht nicht nach einer Telefonnummer oder E-Mail-Adresse aus/);
    expect(await inquiriesOf(contactId)).toHaveLength(0);

    await send(a.businessId, conversationId, "paula@example.test");
    const reply = await last(conversationId);
    expect(reply).toMatch(/Ich habe deine Anfrage an unser Team weitergegeben/);
    expect(reply).toContain("• Worum geht es: Unsere Heizung macht komische Geräusche.");
    expect(reply).not.toContain("• Name:");
    // Erreichbarkeit wird nicht noch einmal in den Verlauf geschrieben
    expect(reply).not.toContain("paula@example.test");

    const rows = await inquiriesOf(contactId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "new", is_test: false, conversation_id: conversationId });
    expect(rows[0].fields).toEqual({ name: "Paula Beispiel", contact: "paula@example.test", topic: "Unsere Heizung macht komische Geräusche." });
    // Kein Kalender: keine Buchung
    expect((await serviceDb().from("bookings").select("id").eq("contact_id", contactId)).data).toHaveLength(0);
  });

  it("WhatsApp: Telefonnummer ist bekannt → wird nicht erfragt, der Server ergänzt sie", async () => {
    const { contactId, conversationId } = await newConversation(a, { name: "Jonas Muster", phone: "+4915100000042" });
    await send(a.businessId, conversationId, "Bei uns tropft der Wasserhahn in der Küche.");
    const reply = await last(conversationId);
    // Name und Nummer kennt der Kanal bereits → sofort aufgenommen
    expect(reply).toMatch(/an unser Team weitergegeben/);
    const rows = await inquiriesOf(contactId);
    expect(rows).toHaveLength(1);
    expect(rows[0].fields).toEqual({ name: "Jonas Muster", contact: "+4915100000042", topic: "Bei uns tropft der Wasserhahn in der Küche." });
  });

  it("nur der Wunsch („Ich bräuchte ein Angebot.“) → zuerst fragen, worum es geht", async () => {
    const { contactId, conversationId } = await newConversation(a, { name: "Besucher 4712" });
    await send(a.businessId, conversationId, "Ich bräuchte ein Angebot.");
    expect(await last(conversationId)).toMatch(/Gern nehme ich deine Anfrage auf[\s\S]*Wie heißt du\?/);
    await send(a.businessId, conversationId, "Tom Test");
    await send(a.businessId, conversationId, "0151 0000 0043");
    expect(await last(conversationId)).toMatch(/Worum geht es genau\?/);
    await send(a.businessId, conversationId, "Neues Bad, ca. 8 m², Start im Frühjahr.");
    expect(await last(conversationId)).toMatch(/an unser Team weitergegeben/);
    expect((await inquiriesOf(contactId))[0].fields).toMatchObject({ name: "Tom Test", topic: "Neues Bad, ca. 8 m², Start im Frühjahr." });
  });

  it("Wissensfrage wird beantwortet, ohne eine Anfrage anzulegen; „nein“ bricht die Aufnahme ab", async () => {
    const { contactId, conversationId } = await newConversation(a, { name: "Besucher 4713" });
    await send(a.businessId, conversationId, "Habt ihr einen Notdienst?");
    expect(await last(conversationId)).toContain("Notdienst rund um die Uhr (Test).");
    await send(a.businessId, conversationId, "Unsere Spülmaschine läuft aus.");
    expect(await last(conversationId)).toMatch(/Wie heißt du\?/);
    await send(a.businessId, conversationId, "Nein, doch nicht");
    expect(await last(conversationId)).toMatch(/ich nehme nichts auf/);
    expect(await inquiriesOf(contactId)).toHaveLength(0);
    const { data: conv } = await serviceDb().from("conversations").select("assistant_state").eq("id", conversationId).single();
    expect(conv!.assistant_state).toEqual({});
  });

  it("Testkontakt → Testanfrage; wird nach 24 Stunden entfernt", async () => {
    const { contactId, conversationId } = await newConversation(a, { name: "Clara Brandt (Test 12)", test: true });
    await send(a.businessId, conversationId, "Die Heizung im Keller bleibt kalt.");
    await send(a.businessId, conversationId, "Clara Brandt");
    await send(a.businessId, conversationId, "clara@example.test");
    const rows = await inquiriesOf(contactId);
    expect(rows).toHaveLength(1);
    expect(rows[0].is_test).toBe(true);
    await serviceDb().from("inquiries").update({ created_at: new Date(Date.now() - 25 * 3600_000).toISOString() }).eq("id", rows[0].id).throwOnError();
    const { data: purged } = await serviceDb().rpc("purge_test_inquiries");
    expect(purged).toBeGreaterThanOrEqual(1);
    expect(await inquiriesOf(contactId)).toHaveLength(0);
  });
});

describe("create_inquiry (RPC)", () => {
  const key = () => `test:${randomUUID()}`;
  it("idempotent; fremder Kontakt und leere Angaben sind ungültig; höchstens 3 je Gespräch und Tag", async () => {
    const db = serviceDb();
    const { contactId, conversationId } = await newConversation(a, { name: "RPC Test" });
    const call = (over: Record<string, unknown> = {}) =>
      db.rpc("create_inquiry", { p_business_id: a.businessId, p_contact_id: contactId, p_conversation_id: conversationId, p_fields: { topic: "x" }, p_idempotency_key: key(), ...over } as never);
    const k = key();
    const first = await call({ p_idempotency_key: k });
    expect(first.data![0].status).toBe("created");
    const again = await call({ p_idempotency_key: k });
    expect(again.data![0]).toEqual({ status: "already_created", inquiry_id: first.data![0].inquiry_id });
    expect((await call({ p_fields: {} })).data![0].status).toBe("invalid");
    expect((await call({ p_contact_id: b.contactId })).data![0].status).toBe("invalid");
    expect((await call({ p_business_id: b.businessId })).data![0].status).toBe("invalid");
    expect((await call()).data![0].status).toBe("created");
    expect((await call()).data![0].status).toBe("created");
    expect((await call()).data![0].status).toBe("too_many");
  });

  it("nur die Service-Rolle darf anlegen", async () => {
    const args = { p_business_id: a.businessId, p_contact_id: a.contactId, p_conversation_id: a.conversationId, p_fields: { topic: "x" }, p_idempotency_key: key() };
    expect((await staffA.rpc("create_inquiry", args)).error).not.toBeNull();
    expect((await anonDb().rpc("create_inquiry", args)).error).not.toBeNull();
    expect((await staffA.rpc("purge_test_inquiries")).error).not.toBeNull();
  });
});

describe("RLS und Status", () => {
  let inquiryA: string;
  let inquiryB: string;
  beforeAll(async () => {
    const db = serviceDb();
    const mk = async (fx: BusinessFixture) =>
      (await db.rpc("create_inquiry", { p_business_id: fx.businessId, p_contact_id: fx.contactId, p_conversation_id: fx.conversationId, p_fields: { name: "N", contact: "n@example.test", topic: "T" }, p_idempotency_key: `rls:${randomUUID()}` })).data![0].inquiry_id!;
    inquiryA = await mk(a);
    inquiryB = await mk(b);
  });

  it("Team sieht nur Anfragen des eigenen Betriebs; anonym sieht nichts", async () => {
    const { data } = await staffA.from("inquiries").select("id, business_id");
    expect(data!.length).toBeGreaterThan(0);
    expect(data!.every((r) => r.business_id === a.businessId)).toBe(true);
    expect((await staffA.from("inquiries").select("id").eq("id", inquiryB)).data).toHaveLength(0);
    expect((await anonDb().from("inquiries").select("id")).data ?? []).toHaveLength(0);
  });

  it("kein direktes Schreiben – auch nicht für Inhaber·in", async () => {
    const ins = await ownerA.from("inquiries").insert({ business_id: a.businessId, contact_id: a.contactId, fields: { topic: "x" }, idempotency_key: `direct:${randomUUID()}` });
    expect(ins.error).not.toBeNull();
    await ownerA.from("inquiries").update({ status: "done" }).eq("id", inquiryA);
    await ownerA.from("inquiries").delete().eq("id", inquiryA);
    const { data } = await serviceDb().from("inquiries").select("status").eq("id", inquiryA).single();
    expect(data!.status).toBe("new");
  });

  it("Status ändert das Team über die RPC – nur im eigenen Betrieb, mit Audit-Eintrag", async () => {
    expect((await staffA.rpc("staff_set_inquiry_status", { p_inquiry_id: inquiryA, p_status: "in_progress" })).error).toBeNull();
    expect((await serviceDb().from("inquiries").select("status").eq("id", inquiryA).single()).data!.status).toBe("in_progress");
    expect((await staffB.rpc("staff_set_inquiry_status", { p_inquiry_id: inquiryA, p_status: "done" })).error).not.toBeNull();
    expect((await staffA.rpc("staff_set_inquiry_status", { p_inquiry_id: inquiryA, p_status: "weg" })).error).not.toBeNull();
    expect((await anonDb().rpc("staff_set_inquiry_status", { p_inquiry_id: inquiryA, p_status: "done" })).error).not.toBeNull();
    const { data: audit } = await serviceDb().from("audit_events").select("details").eq("entity_id", inquiryA).eq("action", "inquiry.status_changed");
    expect(audit).toEqual([{ details: { from: "new", to: "in_progress" } }]);
  });

  it("Zähler: nur der eigene Betrieb", async () => {
    const since = new Date(Date.now() - 7 * 86400_000).toISOString();
    const own = await staffA.rpc("inquiry_counts", { p_business_id: a.businessId, p_since7: since });
    expect((own.data as { created_7: number }).created_7).toBeGreaterThan(0);
    expect((await staffA.rpc("inquiry_counts", { p_business_id: b.businessId, p_since7: since })).error).not.toBeNull();
  });

  it("Datenschutz: Export enthält Anfragen; Löschen entfernt die Angaben; Aufbewahrungsfrist leert erledigte", async () => {
    const db = serviceDb();
    const { data: exported } = await ownerA.rpc("staff_export_contact", { p_contact_id: a.contactId });
    const inq = (exported as { inquiries: { fields: Record<string, string> }[] }).inquiries;
    expect(inq.some((i) => i.fields.topic === "T")).toBe(true);

    // Aufbewahrung: erledigte Anfrage, älter als die Frist
    const { contactId, conversationId } = await newConversation(a, { name: "Alt" });
    const { data: old } = await db.rpc("create_inquiry", { p_business_id: a.businessId, p_contact_id: contactId, p_conversation_id: conversationId, p_fields: { topic: "alt" }, p_idempotency_key: `ret:${randomUUID()}` });
    await db.from("inquiries").update({ status: "done" }).eq("id", old![0].inquiry_id!).throwOnError();
    await db.from("businesses").update({ retention_days_closed_conversations: 30 }).eq("id", a.businessId).throwOnError();
    const future = new Date(Date.now() + 31 * 86400_000).toISOString();
    expect((await db.rpc("apply_retention", { p_business_id: a.businessId, p_now: future })).data).toBeGreaterThanOrEqual(1);
    expect((await db.from("inquiries").select("fields").eq("id", old![0].inquiry_id!).single()).data!.fields).toEqual({});
    // offene Anfragen bleiben
    expect((await db.from("inquiries").select("fields").eq("id", inquiryA).single()).data!.fields).not.toEqual({});

    expect((await ownerA.rpc("staff_anonymize_contact", { p_contact_id: a.contactId })).error).toBeNull();
    const { data: after } = await db.from("inquiries").select("fields, status").eq("id", inquiryA).single();
    expect(after).toEqual({ fields: {}, status: "done" });
  });
});

describe("Externer Buchungslink", () => {
  it("Buchungswunsch → Link als eigene Nachricht, keine eigene Buchung, keine freien Zeiten", async () => {
    const { contactId, conversationId } = await newConversation(c, { name: "Mia Muster" });
    await send(c.businessId, conversationId, "Ich möchte morgen Nachmittag einen Termin buchen.");
    const msgs = await messagesOf(conversationId);
    const link = msgs.find((m) => (m.meta as { kind?: string } | null)?.kind === "booking_link");
    expect(link?.body).toContain("https://buchung.example.test/salon");
    expect(msgs.at(-1)!.body).toMatch(/Link zur Online-Buchung geschickt/);
    expect(msgs.map((m) => m.body).join("\n")).not.toMatch(/freie Zeiten gefunden/);
    expect((await serviceDb().from("bookings").select("id").eq("contact_id", contactId)).data).toHaveLength(0);
  });

  it("Link: nur https, nur Inhaber·in/Admin darf ihn setzen", async () => {
    const ownerC = await userDb(c.ownerEmail);
    const staffC = await userDb(c.staffEmail);
    expect((await ownerC.from("businesses").update({ external_booking_url: "http://unsicher.example.test" }).eq("id", c.businessId)).error).not.toBeNull();
    expect((await ownerC.from("businesses").update({ external_booking_url: "javascript:alert(1)" }).eq("id", c.businessId)).error).not.toBeNull();
    await staffC.from("businesses").update({ external_booking_url: "https://fremd.example.test/x" }).eq("id", c.businessId);
    expect((await serviceDb().from("businesses").select("external_booking_url").eq("id", c.businessId).single()).data!.external_booking_url).toBe("https://buchung.example.test/salon");
    expect((await ownerC.from("businesses").update({ external_booking_url: null }).eq("id", c.businessId).select("id")).data).toHaveLength(1);
  });
});
