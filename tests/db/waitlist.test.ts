import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDaysYmd, berlinToUtc, berlinYmd } from "@/lib/time";
import { processWaitlist } from "@/server/waitlist";
import { availableTools } from "@/tools/conversation";
import { anonDb, cleanupFixtures, createBusinessFixture, serviceDb, TEST_PASSWORD, userDb, type BusinessFixture } from "../support/db";
import { conversation, messagesOf, scriptedModel, send, testConfig } from "../support/engine";

/** Aufgabe 50: Warteliste – Eintrag nur mit Zustimmung, Angebot an die erste Person, Platz kurz reserviert. */

const today = berlinYmd(new Date());
const HOUR = 3_600_000;
const config = testConfig();
const run = (now = new Date()) => processWaitlist(serviceDb(), config, now, { quietHours: null });
let a: BusinessFixture;
let b: BusinessFixture;

beforeAll(async () => {
  a = await createBusinessFixture("wait-a");
  b = await createBusinessFixture("wait-b");
  // genau ein Termin je Tag: 10:00–10:30
  await serviceDb()
    .from("availability")
    .insert([1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ business_id: a.businessId, resource_id: a.resourceId, weekday, start_time: "10:00", end_time: "10:30" })))
    .throwOnError();
});

afterAll(cleanupFixtures);

async function guest(name = "Kim", channel: "web" | "whatsapp" = "web") {
  const db = serviceDb();
  const { data: contact } = await db.from("contacts").insert({ business_id: a.businessId, display_name: `${name} ${randomUUID().slice(0, 6)}`, source: "website" }).select("id").single().throwOnError();
  const { data: conv } = await db.from("conversations").insert({ business_id: a.businessId, contact_id: contact!.id, channel }).select("id").single().throwOnError();
  return { contactId: contact!.id, conversationId: conv!.id };
}
type Guest = Awaited<ReturnType<typeof guest>>;

const dmy = (ymd: string) => {
  const [y, m, d] = ymd.split("-");
  return `${Number(d)}.${Number(m)}.${y}`;
};

/** Belegt den einzigen Termin des Tages. */
async function occupy(day: string) {
  const g = await guest("Belegt");
  const { data, error } = await serviceDb().rpc("book_slot", {
    p_business_id: a.businessId,
    p_contact_id: g.contactId,
    p_conversation_id: g.conversationId,
    p_resource_id: a.resourceId,
    p_service_id: a.serviceId,
    p_starts_at: berlinToUtc(day, "10:00").toISOString(),
    p_party_size: 1,
    p_idempotency_key: `wait:${randomUUID()}`,
    p_created_by: "staff",
  });
  if (error) throw error;
  expect(data![0].status).toBe("booked");
  return data![0].booking_id as string;
}
const free = (bookingId: string) => serviceDb().from("bookings").update({ status: "cancelled", cancelled_at: new Date().toISOString() }).eq("id", bookingId).throwOnError();

/** Im Chat nach dem belegten Tag fragen und der Warteliste zustimmen. */
async function joinViaChat(g: Guest, day: string) {
  await send(a.businessId, g.conversationId, `Ich möchte ein Probetraining am ${dmy(day)} buchen`);
  const ask = (await messagesOf(g.conversationId)).at(-1)!.body;
  expect(ask).toMatch(/keinen freien Termin gefunden\. Soll ich dich auf die Warteliste setzen/);
  await send(a.businessId, g.conversationId, "Ja");
}
const entryOf = async (g: Guest) =>
  (await serviceDb().from("waitlist_entries").select("status, note, date_from, date_to, hold_until, held_starts_at").eq("contact_id", g.contactId).order("created_at").limit(1).single()).data!;
const offers = async (g: Guest) => (await messagesOf(g.conversationId)).filter((m) => (m.meta as { kind?: string } | null)?.kind === "waitlist_offer");

describe("Eintrag in die Warteliste", () => {
  it("Werkzeug nur für Termine mit Uhrzeit im eigenen Kalender", () => {
    const base = { membershipFlow: false };
    expect(availableTools({ ...base, bookingModel: "slot" })).toContain("join_waitlist");
    expect(availableTools({ ...base, bookingModel: "stay" })).not.toContain("join_waitlist");
    expect(availableTools({ ...base, bookingModel: "lead" })).not.toContain("join_waitlist");
    expect(availableTools({ ...base, bookingModel: "slot", externalBooking: true })).not.toContain("join_waitlist");
  });

  it("nichts frei → Angebot; erst nach „Ja“ entsteht der Eintrag mit dem gesuchten Zeitraum", async () => {
    const day = addDaysYmd(today, 5);
    await occupy(day);
    const g = await guest();
    await send(a.businessId, g.conversationId, `Ich möchte ein Probetraining am ${dmy(day)} buchen`);
    expect((await conversation(g.conversationId)).assistant_state).toMatchObject({ awaiting: "waitlist_offer", waitlistWish: { service: "probetraining", from: day, to: day } });
    expect((await serviceDb().from("waitlist_entries").select("id").eq("contact_id", g.contactId)).data).toHaveLength(0);

    await send(a.businessId, g.conversationId, "Ja gerne");
    expect((await messagesOf(g.conversationId)).at(-1)!.body).toMatch(/^Erledigt – du stehst auf der Warteliste: Probetraining, .*2 Stunden für dich reserviert/);
    expect(await entryOf(g)).toMatchObject({ status: "waiting", date_from: day, date_to: day });
    expect((await conversation(g.conversationId)).assistant_state).not.toHaveProperty("waitlistWish");
  });

  it("„Nein“ oder ein anderer Tag: kein Eintrag", async () => {
    const day = addDaysYmd(today, 5);
    const g = await guest();
    await send(a.businessId, g.conversationId, `Ich möchte ein Probetraining am ${dmy(day)} buchen`);
    await send(a.businessId, g.conversationId, "Nein danke");
    expect((await serviceDb().from("waitlist_entries").select("id").eq("contact_id", g.contactId)).data).toHaveLength(0);

    const other = await guest();
    await send(a.businessId, other.conversationId, `Ich möchte ein Probetraining am ${dmy(day)} buchen`);
    await send(a.businessId, other.conversationId, `Dann lieber am ${dmy(addDaysYmd(today, 12))}`);
    expect((await messagesOf(other.conversationId)).at(-1)!.body).toMatch(/freie Zeiten gefunden/);
    expect((await serviceDb().from("waitlist_entries").select("id").eq("contact_id", other.contactId)).data).toHaveLength(0);
  });

  it("Modell ruft join_waitlist ohne erfolglose Suche oder ohne „Ja“ auf: kein Eintrag", async () => {
    const day = addDaysYmd(today, 5);
    const g = await guest();
    const direct = scriptedModel([() => ({ type: "tool_calls", calls: [{ id: "1", name: "join_waitlist", arguments: "{}" }] }), () => ({ type: "text", text: "Du stehst auf der Liste." })]);
    await send(a.businessId, g.conversationId, "Ja", { adapter: direct });
    const pushy = scriptedModel([
      () => ({ type: "tool_calls", calls: [{ id: "1", name: "find_availability", arguments: JSON.stringify({ service: "probetraining", date_from: day, date_to: day, time_of_day: "any" }) }, { id: "2", name: "join_waitlist", arguments: "{}" }] }),
      () => ({ type: "text", text: "Du stehst auf der Liste." }),
    ]);
    await send(a.businessId, g.conversationId, "Habt ihr da was frei?", { adapter: pushy });
    expect((await serviceDb().from("waitlist_entries").select("id").eq("contact_id", g.contactId)).data).toHaveLength(0);
  });

  it("doppelt eintragen → „schon auf der Warteliste“; höchstens drei offene Einträge", async () => {
    const day = addDaysYmd(today, 5);
    const g = await guest();
    await joinViaChat(g, day);
    await joinViaChat(g, day);
    expect((await messagesOf(g.conversationId)).at(-1)!.body).toMatch(/schon auf der Warteliste/);
    expect((await serviceDb().from("waitlist_entries").select("id").eq("contact_id", g.contactId)).data).toHaveLength(1);

    const db = serviceDb();
    const args = (offset: number) => ({ p_business_id: a.businessId, p_contact_id: g.contactId, p_conversation_id: g.conversationId, p_service_id: a.serviceId, p_date_from: addDaysYmd(today, offset), p_date_to: addDaysYmd(today, offset), p_time_of_day: "any", p_party_size: 1 });
    expect((await db.rpc("join_waitlist", args(20))).data).toBe("joined");
    expect((await db.rpc("join_waitlist", args(21))).data).toBe("joined");
    expect((await db.rpc("join_waitlist", args(22))).data).toBe("limit");
    // fremder Kontakt/Betrieb oder vergangener Zeitraum
    expect((await db.rpc("join_waitlist", { ...args(23), p_business_id: b.businessId })).data).toBe("invalid");
    expect((await db.rpc("join_waitlist", { ...args(-2), p_contact_id: (await guest()).contactId })).data).toBe("invalid");
    await db.from("waitlist_entries").update({ status: "cancelled" }).eq("contact_id", g.contactId).throwOnError();
  });
});

describe("Platz wird frei", () => {
  it("erste Person bekommt genau eine Nachricht, der Platz ist reserviert; „Ja“ bucht", async () => {
    const day = addDaysYmd(today, 6);
    const booked = await occupy(day);
    const first = await guest("Ada");
    const second = await guest("Ben");
    await joinViaChat(first, day);
    await joinViaChat(second, day);
    expect((await run()).offered).toBe(0);

    await free(booked);
    const r = await run();
    expect(r.offered).toBe(1);
    const msgs = await offers(first);
    expect(msgs).toHaveLength(1);
    expect(msgs[0].body).toMatch(/digitale Assistenz \(KI\).*Warteliste – es ist etwas frei geworden: Probetraining, .*10:00 Uhr \(Test Trainer\).*2 Stunden für dich reserviert/);
    expect(await entryOf(first)).toMatchObject({ status: "offered" });
    expect(await offers(second)).toHaveLength(0);
    expect(await entryOf(second)).toMatchObject({ status: "waiting" });

    // Reserviert: Andere finden den Platz nicht, ein weiterer Lauf bietet ihn niemandem an
    const third = await guest("Cem");
    await send(a.businessId, third.conversationId, `Ich möchte ein Probetraining am ${dmy(day)} buchen`);
    expect((await messagesOf(third.conversationId)).at(-1)!.body).toMatch(/keinen freien Termin gefunden/);
    await run();
    expect(await offers(second)).toHaveLength(0);
    expect(await offers(first)).toHaveLength(1);

    await send(a.businessId, first.conversationId, "Ja");
    expect((await messagesOf(first.conversationId)).at(-1)!.body).toMatch(/^Erledigt – Probetraining am .* ist bestätigt/);
    const { data: bookings } = await serviceDb().from("bookings").select("status, starts_at").eq("contact_id", first.contactId);
    expect(bookings).toEqual([{ status: "confirmed", starts_at: expect.stringContaining("") }]);
    await run();
    expect(await entryOf(first)).toMatchObject({ status: "booked" });
    expect(await offers(second)).toHaveLength(0);
  });

  it("keine Antwort: nach der Reservierungszeit ist die nächste Person dran", async () => {
    const day = addDaysYmd(today, 7);
    const booked = await occupy(day);
    const first = await guest("Dia");
    const second = await guest("Eli");
    await joinViaChat(first, day);
    await joinViaChat(second, day);
    await free(booked);
    const now = new Date();
    await run(now);
    expect(await entryOf(first)).toMatchObject({ status: "offered" });
    const hold = new Date((await entryOf(first)).hold_until!).getTime();
    expect(hold - now.getTime()).toBe(2 * HOUR);

    await run(new Date(now.getTime() + 3 * HOUR));
    expect(await entryOf(first)).toMatchObject({ status: "expired", note: "nicht bestätigt" });
    expect(await offers(second)).toHaveLength(1);
    expect(await offers(first)).toHaveLength(1);
  });

  it("abgemeldet oder WhatsApp-Fenster zu (ohne Vorlage): keine Nachricht, die nächste Person ist dran", async () => {
    const day = addDaysYmd(today, 8);
    const booked = await occupy(day);
    const optedOut = await guest("Fay");
    const closed = await guest("Gus", "whatsapp");
    const third = await guest("Hal");
    await joinViaChat(optedOut, day);
    await send(a.businessId, optedOut.conversationId, "Stopp");
    await joinViaChat(closed, day);
    // letzte Kundennachricht liegt zwei Tage zurück
    await serviceDb().from("messages").update({ created_at: new Date(Date.now() - 48 * HOUR).toISOString() }).eq("conversation_id", closed.conversationId).eq("role", "customer").throwOnError();
    await joinViaChat(third, day);
    await free(booked);
    const r = await run();
    expect(r.not_sent).toBe(2);
    expect(await entryOf(optedOut)).toMatchObject({ status: "expired", note: "abgemeldet" });
    expect(await entryOf(closed)).toMatchObject({ status: "expired", note: "Nachrichtenfenster geschlossen" });
    expect(await offers(optedOut)).toHaveLength(0);
    expect(await offers(closed)).toHaveLength(0);
    expect(await offers(third)).toHaveLength(1);
  });

  it("WhatsApp-Fenster zu, aber freigegebene Hinweis-Vorlage „warteliste_frei“: Angebot als Vorlage", async () => {
    const db = serviceDb();
    await db.from("message_templates").insert({ business_id: a.businessId, name: "warteliste_frei", category: "utility", status: "approved", body: "Hallo {{1}}, es ist etwas frei geworden: {{2}}. Antworte mit Ja, dann buche ich für dich." }).throwOnError();
    const day = addDaysYmd(today, 9);
    const booked = await occupy(day);
    const g = await guest("Ina", "whatsapp");
    await joinViaChat(g, day);
    await db.from("messages").update({ created_at: new Date(Date.now() - 48 * HOUR).toISOString() }).eq("conversation_id", g.conversationId).eq("role", "customer").throwOnError();
    await free(booked);
    expect((await run()).template).toBe(1);
    const msg = (await offers(g))[0];
    expect(msg.body).toMatch(/^Hallo Ina, es ist etwas frei geworden: Probetraining, /);
    expect(msg.meta).toMatchObject({ template: { name: "warteliste_frei", category: "utility" } });
  });

  it("nachts kein Angebot; Zeitraum vorbei → Eintrag verfällt", async () => {
    const day = addDaysYmd(today, 10);
    const g = await guest("Jon");
    const db = serviceDb();
    expect((await db.rpc("join_waitlist", { p_business_id: a.businessId, p_contact_id: g.contactId, p_conversation_id: g.conversationId, p_service_id: a.serviceId, p_date_from: day, p_date_to: day, p_time_of_day: "any", p_party_size: 1 })).data).toBe("joined");
    const night = await processWaitlist(db, config, berlinToUtc(addDaysYmd(today, 1), "03:00"));
    expect(night.quiet_hours).toBe(1);
    expect(await offers(g)).toHaveLength(0);

    await run(berlinToUtc(addDaysYmd(day, 1), "12:00"));
    expect(await entryOf(g)).toMatchObject({ status: "expired", note: "Zeitraum vorbei" });
    expect(await offers(g)).toHaveLength(0);
  });
});

describe("Datenschutz", () => {
  it("Datenauskunft enthält die Warteliste; Anonymisieren beendet offene Einträge", async () => {
    const day = addDaysYmd(today, 13);
    const g = await guest("Lia");
    const db = serviceDb();
    await db.rpc("join_waitlist", { p_business_id: a.businessId, p_contact_id: g.contactId, p_conversation_id: g.conversationId, p_service_id: a.serviceId, p_date_from: day, p_date_to: day, p_time_of_day: "afternoon", p_party_size: 2 });
    const owner = await userDb(a.ownerEmail, TEST_PASSWORD);
    const { data: exported, error } = await owner.rpc("staff_export_contact", { p_contact_id: g.contactId });
    expect(error).toBeNull();
    expect((exported as { waitlist: unknown[] }).waitlist).toEqual([
      expect.objectContaining({ status: "waiting", service: "Probetraining", date_from: day, date_to: day, time_of_day: "afternoon", party_size: 2 }),
    ]);
    expect((await owner.rpc("staff_anonymize_contact", { p_contact_id: g.contactId })).error).toBeNull();
    expect(await entryOf(g)).toMatchObject({ status: "cancelled", note: "Kontakt gelöscht" });
    // danach bekommt die Person kein Angebot mehr
    await run();
    expect(await offers(g)).toHaveLength(0);
  });
});

describe("Zugriff", () => {
  it("Team liest und entfernt eigene Einträge; fremde Betriebe und Anonyme sehen nichts; kein direktes Schreiben", async () => {
    const day = addDaysYmd(today, 11);
    const g = await guest("Kai");
    const db = serviceDb();
    await db.rpc("join_waitlist", { p_business_id: a.businessId, p_contact_id: g.contactId, p_conversation_id: g.conversationId, p_service_id: a.serviceId, p_date_from: day, p_date_to: day, p_time_of_day: "any", p_party_size: 1 });
    const { data: entry } = await db.from("waitlist_entries").select("id").eq("contact_id", g.contactId).single();

    const staff = await userDb(a.staffEmail, TEST_PASSWORD);
    const other = await userDb(b.ownerEmail, TEST_PASSWORD);
    expect((await staff.from("waitlist_entries").select("id").eq("id", entry!.id)).data).toHaveLength(1);
    expect((await other.from("waitlist_entries").select("id").eq("id", entry!.id)).data).toHaveLength(0);
    expect((await anonDb().from("waitlist_entries").select("id")).data ?? []).toHaveLength(0);

    expect((await staff.from("waitlist_entries").insert({ business_id: a.businessId, contact_id: g.contactId, conversation_id: g.conversationId, service_id: a.serviceId, date_from: day, date_to: day }).select("id")).error).not.toBeNull();
    await staff.from("waitlist_entries").update({ status: "booked" }).eq("id", entry!.id);
    await staff.from("waitlist_entries").delete().eq("id", entry!.id);
    expect((await db.from("waitlist_entries").select("status").eq("id", entry!.id).single()).data!.status).toBe("waiting");

    for (const fn of ["join_waitlist", "offer_waitlist_slot", "expire_waitlist"] as const) {
      const { error } = await staff.rpc(fn as never, {} as never);
      expect(error, fn).not.toBeNull();
    }
    expect((await other.rpc("staff_remove_waitlist_entry", { p_entry_id: entry!.id })).error).not.toBeNull();
    expect((await db.from("waitlist_entries").select("status").eq("id", entry!.id).single()).data!.status).toBe("waiting");
    expect((await staff.rpc("staff_remove_waitlist_entry", { p_entry_id: entry!.id })).error).toBeNull();
    expect((await db.from("waitlist_entries").select("status, note").eq("id", entry!.id).single()).data).toEqual({ status: "cancelled", note: "vom Team entfernt" });
  });
});
