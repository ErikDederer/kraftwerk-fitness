import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDaysYmd, berlinToUtc, berlinYmd } from "@/lib/time";
import { sendBookingReminders } from "@/server/reminders";
import { availableTools } from "@/tools/conversation";
import { cleanupFixtures, createBusinessFixture, serviceDb, TEST_PASSWORD, userDb, type BusinessFixture } from "../support/db";
import { conversation, messagesOf, scriptedModel, send, testConfig } from "../support/engine";

/** Aufgabe 49: Terminerinnerung (Fenster, Vorlage, Abmeldung), Absage und Umbuchung im Chat. */

const today = berlinYmd(new Date());
const HOUR = 3_600_000;
let a: BusinessFixture;
let b: BusinessFixture;
const config = { ...testConfig(), costs: { whatsapp: { marketingEur: 0.11, utilityEur: 0.05, serviceEur: 0, freeServicePerMonth: 1000 } } };

beforeAll(async () => {
  a = await createBusinessFixture("rem-a");
  b = await createBusinessFixture("rem-b");
  const db = serviceDb();
  await db
    .from("availability")
    .insert([a, b].flatMap((fx) => [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ business_id: fx.businessId, resource_id: fx.resourceId, weekday, start_time: "08:00", end_time: "20:00" }))))
    .throwOnError();
});

afterAll(cleanupFixtures);

/** Neuer Kontakt mit eigenem Gespräch – so stören sich die Fälle nicht. */
async function guest(channel: "web" | "whatsapp" = "web", fx: BusinessFixture = a) {
  const db = serviceDb();
  const { data: contact } = await db.from("contacts").insert({ business_id: fx.businessId, display_name: `Kim ${randomUUID().slice(0, 6)}`, source: "website" }).select("id").single().throwOnError();
  const { data: conv } = await db.from("conversations").insert({ business_id: fx.businessId, contact_id: contact!.id, channel }).select("id").single().throwOnError();
  return { contactId: contact!.id, conversationId: conv!.id };
}

let slot = 0;
/** Bucht einen Termin in `days` Tagen; jede Buchung bekommt eine eigene Uhrzeit. */
async function book(g: { contactId: string; conversationId: string }, days: number, fx: BusinessFixture = a) {
  slot += 1;
  const startsAt = berlinToUtc(addDaysYmd(today, days), `${String(8 + (slot % 12)).padStart(2, "0")}:00`);
  const { data, error } = await serviceDb().rpc("book_slot", {
    p_business_id: fx.businessId,
    p_contact_id: g.contactId,
    p_conversation_id: g.conversationId,
    p_resource_id: fx.resourceId,
    p_service_id: fx.serviceId,
    p_starts_at: startsAt.toISOString(),
    p_party_size: 1,
    p_idempotency_key: `rem:${randomUUID()}`,
    p_created_by: "staff",
  });
  if (error) throw error;
  expect(data![0].status).toBe("booked");
  return { id: data![0].booking_id as string, startsAt };
}

const booking = async (id: string) => (await serviceDb().from("bookings").select("status, reminder_status, reminder_note").eq("id", id).single()).data!;
/** „Jetzt“ für den Job: so viele Stunden vor dem Termin. */
const before = (startsAt: Date, hours: number) => new Date(startsAt.getTime() - hours * HOUR);

describe("Terminerinnerung", () => {
  it("Web-Chat: eine Erinnerung im eingestellten Abstand – und nur eine", async () => {
    const g = await guest("web");
    const bk = await book(g, 6);
    // noch zu früh (30 Stunden vorher, eingestellt sind 24)
    await sendBookingReminders(serviceDb(), config, before(bk.startsAt, 30));
    expect((await booking(bk.id)).reminder_status).toBeNull();

    const r = await sendBookingReminders(serviceDb(), config, before(bk.startsAt, 20));
    expect(r.sent).toBe(1);
    const msgs = (await messagesOf(g.conversationId)).filter((m) => (m.meta as { kind?: string } | null)?.kind === "booking_reminder");
    expect(msgs).toHaveLength(1);
    expect(msgs[0].body).toMatch(/digitale Assistenz \(KI\)/);
    expect(msgs[0].body).toMatch(/Kurze Erinnerung: Probetraining, .* Uhr \(Test Trainer\)/);
    expect(msgs[0].body).toMatch(/verschiebe oder sage für dich ab/);
    expect(await booking(bk.id)).toMatchObject({ reminder_status: "sent", reminder_note: "frei" });

    await sendBookingReminders(serviceDb(), config, before(bk.startsAt, 10));
    expect((await messagesOf(g.conversationId)).filter((m) => (m.meta as { kind?: string } | null)?.kind === "booking_reminder")).toHaveLength(1);
  });

  it("Anrede „Sie“ gilt auch für die Erinnerung", async () => {
    await serviceDb().from("businesses").update({ address_form: "sie" }).eq("id", b.businessId).throwOnError();
    const g = await guest("web", b);
    const bk = await book(g, 6, b);
    await sendBookingReminders(serviceDb(), config, before(bk.startsAt, 20));
    const body = (await messagesOf(g.conversationId)).at(-1)!.body;
    expect(body).toMatch(/^Guten Tag/);
    expect(body).toMatch(/für Sie ab/);
  });

  it("WhatsApp außerhalb des 24-Stunden-Fensters ohne Vorlage: keine Nachricht, begründet übersprungen", async () => {
    const g = await guest("whatsapp");
    await serviceDb().from("messages").insert({ business_id: a.businessId, conversation_id: g.conversationId, role: "customer", body: "Hallo" }).throwOnError();
    const bk = await book(g, 6);
    const r = await sendBookingReminders(serviceDb(), config, before(bk.startsAt, 20));
    expect(r.window_closed).toBe(1);
    expect(await booking(bk.id)).toMatchObject({ reminder_status: "skipped", reminder_note: "Nachrichtenfenster geschlossen" });
    expect((await messagesOf(g.conversationId)).filter((m) => m.role === "assistant")).toHaveLength(0);
  });

  it("WhatsApp im offenen Fenster: freie Nachricht ohne Vorlage und ohne Kosten", async () => {
    const g = await guest("whatsapp");
    const bk = await book(g, 6);
    const now = before(bk.startsAt, 20);
    await serviceDb().from("messages").insert({ business_id: a.businessId, conversation_id: g.conversationId, role: "customer", body: "Bis dann!", created_at: new Date(now.getTime() - 2 * HOUR).toISOString() }).throwOnError();
    const r = await sendBookingReminders(serviceDb(), config, now);
    expect(r.sent).toBe(1);
    const last = (await messagesOf(g.conversationId)).filter((m) => m.role === "assistant").at(-1)!;
    expect((last.meta as { template?: unknown }).template).toBeUndefined();
  });

  it("WhatsApp außerhalb des Fensters mit freigegebener Hinweis-Vorlage: Vorlage, Kosten als Service gebucht", async () => {
    const db = serviceDb();
    await db
      .from("message_templates")
      .insert([
        { business_id: a.businessId, name: "termin_erinnerung", category: "utility", status: "approved", body: "Hallo {{1}}, kurze Erinnerung: {{2}}. Antworte hier, wenn du verschieben möchtest." },
        // Werbe-Vorlagen und nicht freigegebene Vorlagen dürfen nie für Erinnerungen verwendet werden
        { business_id: a.businessId, name: "angebot", category: "marketing", status: "approved", body: "Hallo {{1}}, komm wieder!" },
      ])
      .throwOnError();
    const g = await guest("whatsapp");
    await db.from("messages").insert({ business_id: a.businessId, conversation_id: g.conversationId, role: "customer", body: "Hallo" }).throwOnError();
    const bk = await book(g, 6);
    const r = await sendBookingReminders(db, config, before(bk.startsAt, 20));
    expect(r.template).toBe(1);
    const last = (await messagesOf(g.conversationId)).filter((m) => m.role === "assistant").at(-1)!;
    expect(last.body).toMatch(/^Hallo Kim, kurze Erinnerung: Probetraining, /);
    expect(last.meta).toMatchObject({ kind: "booking_reminder", template: { name: "termin_erinnerung", category: "utility", language: "de" } });
    expect((last.meta as { template: { params: string[] } }).template.params[0]).toBe("Kim");
    const { data: usage } = await db.from("usage_events").select("kind, cost_eur").eq("business_id", a.businessId).eq("kind", "whatsapp_utility");
    expect(usage).toHaveLength(1);
    expect(Number(usage![0].cost_eur)).toBe(0.05);
    expect(await booking(bk.id)).toMatchObject({ reminder_status: "sent", reminder_note: "Vorlage" });
  });

  it("nach Abmeldung keine Erinnerung", async () => {
    const g = await guest("web");
    expect(await send(a.businessId, g.conversationId, "Stopp")).toBeTruthy();
    const bk = await book(g, 6);
    const count = (await messagesOf(g.conversationId)).length;
    await sendBookingReminders(serviceDb(), config, before(bk.startsAt, 20));
    expect(await booking(bk.id)).toMatchObject({ reminder_status: "skipped", reminder_note: "abgemeldet" });
    expect((await messagesOf(g.conversationId)).length).toBe(count);
  });

  it("kurzfristig gebucht (innerhalb der Erinnerungszeit): keine Erinnerung", async () => {
    // Erinnerung 7 Tage vorher eingestellt, gebucht wird 6 Tage vorher
    const db = serviceDb();
    await db.from("businesses").update({ booking_reminder_hours: 168 }).eq("id", b.businessId).throwOnError();
    const g = await guest("web", b);
    const bk = await book(g, 6, b);
    const r = await sendBookingReminders(db, config, new Date());
    expect(r.skipped).toBe(1);
    expect(await booking(bk.id)).toMatchObject({ reminder_status: "skipped", reminder_note: "kurzfristig gebucht" });
    await db.from("businesses").update({ booking_reminder_hours: 24 }).eq("id", b.businessId).throwOnError();
    expect((await messagesOf(g.conversationId)).filter((m) => m.role === "assistant")).toHaveLength(0);
  });

  it("abgesagte Buchungen und ausgeschaltete Erinnerung: nichts wird gesendet", async () => {
    const db = serviceDb();
    const g = await guest("web");
    const cancelled = await book(g, 6);
    await db.from("bookings").update({ status: "cancelled", cancelled_at: new Date().toISOString() }).eq("id", cancelled.id).throwOnError();
    await sendBookingReminders(db, config, before(cancelled.startsAt, 20));
    expect((await booking(cancelled.id)).reminder_status).toBeNull();

    const off = await book(g, 7);
    await db.from("businesses").update({ booking_reminder_hours: null }).eq("id", a.businessId).throwOnError();
    await sendBookingReminders(db, config, before(off.startsAt, 20));
    expect((await booking(off.id)).reminder_status).toBeNull();
    await db.from("businesses").update({ booking_reminder_hours: 24 }).eq("id", a.businessId).throwOnError();
    expect((await messagesOf(g.conversationId)).filter((m) => m.role === "assistant")).toHaveLength(0);
  });

  it("Erinnerungs- und Absagefunktion sind nur für den Server aufrufbar; die Einstellung darf nur die Leitung ändern", async () => {
    const owner = await userDb(a.ownerEmail, TEST_PASSWORD);
    const staff = await userDb(a.staffEmail, TEST_PASSWORD);
    const g = await guest("web");
    const bk = await book(g, 6);
    const r1 = await owner.rpc("send_booking_reminder", { p_business_id: a.businessId, p_booking_id: bk.id, p_now: new Date().toISOString(), p_body: "x" });
    expect(r1.error).not.toBeNull();
    const r2 = await owner.rpc("customer_cancel_booking", { p_business_id: a.businessId, p_contact_id: g.contactId, p_booking_id: bk.id });
    expect(r2.error).not.toBeNull();
    expect((await booking(bk.id)).status).toBe("confirmed");
    const r3 = await owner.rpc("deliver_proactive_message", { p_business_id: a.businessId, p_conversation_id: g.conversationId, p_contact_id: g.contactId, p_now: new Date().toISOString(), p_kind: "x", p_body: "Werbung!" });
    expect(r3.error).not.toBeNull();
    expect((await messagesOf(g.conversationId)).filter((m) => m.role === "assistant")).toHaveLength(0);

    await staff.from("businesses").update({ booking_reminder_hours: 2 }).eq("id", a.businessId);
    expect((await serviceDb().from("businesses").select("booking_reminder_hours").eq("id", a.businessId).single()).data!.booking_reminder_hours).toBe(24);
    const other = await userDb(b.ownerEmail, TEST_PASSWORD);
    await other.from("businesses").update({ booking_reminder_hours: 2 }).eq("id", a.businessId);
    expect((await serviceDb().from("businesses").select("booking_reminder_hours").eq("id", a.businessId).single()).data!.booking_reminder_hours).toBe(24);
  });
});

describe("Absage im Chat", () => {
  it("Werkzeuge nur mit eigenem Kalender – nicht bei Anfragen oder externem Buchungslink", () => {
    const base = { membershipFlow: false };
    expect(availableTools({ ...base, bookingModel: "slot" })).toEqual(expect.arrayContaining(["get_my_bookings", "select_booking", "cancel_booking"]));
    expect(availableTools({ ...base, bookingModel: "stay" })).toContain("cancel_booking");
    expect(availableTools({ ...base, bookingModel: "lead" })).not.toContain("get_my_bookings");
    expect(availableTools({ ...base, bookingModel: "slot", externalBooking: true })).not.toContain("cancel_booking");
  });

  it("eine Buchung: Rückfrage, erst nach „Ja“ abgesagt", async () => {
    const g = await guest("web");
    const bk = await book(g, 4);
    await send(a.businessId, g.conversationId, "Ich muss meinen Termin leider absagen");
    const ask = (await messagesOf(g.conversationId)).at(-1)!;
    expect(ask.body).toMatch(/Soll ich das wirklich absagen\?\n• Probetraining, /);
    expect((await booking(bk.id)).status).toBe("confirmed");
    expect((await conversation(g.conversationId)).assistant_state).toMatchObject({ awaiting: "cancel_confirmation", pendingBookingRef: "B1" });

    await send(a.businessId, g.conversationId, "Ja");
    expect((await messagesOf(g.conversationId)).at(-1)!.body).toMatch(/^Erledigt – Probetraining, .* ist abgesagt/);
    expect((await booking(bk.id)).status).toBe("cancelled");
    const { data: audit } = await serviceDb().from("audit_events").select("action, actor_type").eq("entity_id", bk.id).eq("action", "booking.cancelled_by_customer");
    expect(audit).toEqual([{ action: "booking.cancelled_by_customer", actor_type: "assistant" }]);
  });

  it("„Nein“ auf die Rückfrage: die Buchung bleibt", async () => {
    const g = await guest("web");
    const bk = await book(g, 4);
    await send(a.businessId, g.conversationId, "Bitte storniere meinen Termin");
    await send(a.businessId, g.conversationId, "Nein, doch nicht");
    expect((await messagesOf(g.conversationId)).at(-1)!.body).toMatch(/bleibt alles wie gebucht/);
    expect((await booking(bk.id)).status).toBe("confirmed");
    expect((await conversation(g.conversationId)).assistant_state).not.toHaveProperty("pendingBookingRef");
  });

  it("mehrere Buchungen: Auswahl per Nummer", async () => {
    const g = await guest("web");
    const first = await book(g, 4);
    const second = await book(g, 5);
    await send(a.businessId, g.conversationId, "Ich möchte einen Termin absagen");
    expect((await messagesOf(g.conversationId)).at(-1)!.body).toMatch(/Welche möchtest du absagen\?.*\n1\. .*\n2\. /);
    await send(a.businessId, g.conversationId, "die 2");
    await send(a.businessId, g.conversationId, "ja bitte");
    expect((await booking(first.id)).status).toBe("confirmed");
    expect((await booking(second.id)).status).toBe("cancelled");
  });

  it("keine Buchung vorhanden: ehrliche Antwort", async () => {
    const g = await guest("web");
    await send(a.businessId, g.conversationId, "Ich möchte meinen Termin absagen");
    expect((await messagesOf(g.conversationId)).at(-1)!.body).toMatch(/keine kommende .* von dir/);
  });

  it("Regelfrage bleibt eine Wissensfrage", async () => {
    const g = await guest("web");
    await book(g, 4);
    await send(a.businessId, g.conversationId, "Bis wann kann ich absagen?");
    expect((await messagesOf(g.conversationId)).at(-1)!.body).not.toMatch(/wirklich absagen/);
  });

  it("Modell ruft cancel_booking ohne Vormerkung oder ohne „Ja“ auf: der Server sagt nicht ab", async () => {
    const g = await guest("web");
    const bk = await book(g, 4);
    const direct = scriptedModel([
      () => ({ type: "tool_calls", calls: [{ id: "1", name: "get_my_bookings", arguments: JSON.stringify({ intent: "cancel" }) }, { id: "2", name: "cancel_booking", arguments: JSON.stringify({ booking_ref: "B1" }) }] }),
      () => ({ type: "text", text: "Ist abgesagt." }),
    ]);
    await send(a.businessId, g.conversationId, "Ja", { adapter: direct });
    expect((await booking(bk.id)).status).toBe("confirmed");

    // Vorgemerkt, aber die Kundennachricht ist keine Zustimmung
    const pushy = scriptedModel([
      () => ({ type: "tool_calls", calls: [{ id: "1", name: "get_my_bookings", arguments: JSON.stringify({ intent: "cancel" }) }, { id: "2", name: "select_booking", arguments: JSON.stringify({ booking_ref: "B1", intent: "cancel" }) }, { id: "3", name: "cancel_booking", arguments: JSON.stringify({ booking_ref: "B1" }) }] }),
      () => ({ type: "text", text: "Ist abgesagt." }),
    ]);
    await send(a.businessId, g.conversationId, "Was kostet das Training?", { adapter: pushy });
    expect((await booking(bk.id)).status).toBe("confirmed");
  });

  it("echtes Modell (ohne „awaiting“): Vormerkung hält bis zur nächsten Nachricht, „Ja“ sagt ab", async () => {
    const g = await guest("web");
    const bk = await book(g, 4);
    const ask = scriptedModel([
      () => ({ type: "tool_calls", calls: [{ id: "1", name: "get_my_bookings", arguments: JSON.stringify({ intent: "cancel" }) }] }),
      () => ({ type: "tool_calls", calls: [{ id: "2", name: "select_booking", arguments: JSON.stringify({ booking_ref: "B1", intent: "cancel" }) }] }),
      () => ({ type: "text", text: "Soll ich das Probetraining wirklich absagen?" }),
    ]);
    await send(a.businessId, g.conversationId, "Ich kann leider nicht kommen", { adapter: ask });
    expect((await conversation(g.conversationId)).assistant_state).toMatchObject({ pendingBookingRef: "B1" });
    const confirm = scriptedModel([
      () => ({ type: "tool_calls", calls: [{ id: "3", name: "cancel_booking", arguments: JSON.stringify({ booking_ref: "B1" }) }] }),
      () => ({ type: "text", text: "Erledigt, ist abgesagt." }),
    ]);
    await send(a.businessId, g.conversationId, "Ja", { adapter: confirm });
    expect((await booking(bk.id)).status).toBe("cancelled");
  });

  it("fremde Buchungen sind unerreichbar: anderer Kontakt, anderer Betrieb", async () => {
    const mine = await guest("web");
    const other = await guest("web");
    const foreign = await book(other, 4);
    const db = serviceDb();
    expect((await db.rpc("customer_cancel_booking", { p_business_id: a.businessId, p_contact_id: mine.contactId, p_booking_id: foreign.id })).data).toBe("not_found");
    expect((await db.rpc("customer_cancel_booking", { p_business_id: b.businessId, p_contact_id: other.contactId, p_booking_id: foreign.id })).data).toBe("not_found");
    await send(a.businessId, mine.conversationId, "Ich möchte meinen Termin absagen");
    expect((await messagesOf(mine.conversationId)).at(-1)!.body).toMatch(/keine kommende/);
    expect((await booking(foreign.id)).status).toBe("confirmed");
  });
});

describe("Umbuchung im Chat", () => {
  it("alter Termin bleibt bis zur neuen Buchung, danach sagt der Server ihn ab", async () => {
    const g = await guest("web");
    const old = await book(g, 4);
    await send(a.businessId, g.conversationId, "Kann ich meinen Termin verschieben?");
    expect((await messagesOf(g.conversationId)).at(-1)!.body).toMatch(/Gern, ich verschiebe: Probetraining, [\s\S]*Bis der neue Termin steht, bleibt der alte bestehen/);
    expect((await conversation(g.conversationId)).assistant_state).toMatchObject({ rescheduleRef: "B1", awaiting: "booking_when" });

    const target = addDaysYmd(today, 9);
    const [y, m, d] = target.split("-");
    await send(a.businessId, g.conversationId, `Am ${Number(d)}.${Number(m)}.${y} um 10 Uhr`);
    expect((await messagesOf(g.conversationId)).at(-1)!.body).toMatch(/freie Zeiten gefunden/);
    await send(a.businessId, g.conversationId, "1");
    expect((await booking(old.id)).status).toBe("confirmed");
    await send(a.businessId, g.conversationId, "Ja");
    const done = (await messagesOf(g.conversationId)).at(-1)!.body;
    expect(done).toMatch(/^Erledigt – verschoben auf: Probetraining am /);
    expect(done).toMatch(/Der bisherige Termin \(.*\) ist abgesagt/);
    expect((await booking(old.id)).status).toBe("cancelled");
    const { data: all } = await serviceDb().from("bookings").select("status, starts_at").eq("contact_id", g.contactId).eq("status", "confirmed");
    expect(all).toHaveLength(1);
    expect(berlinYmd(new Date(all![0].starts_at))).toBe(target);
    expect((await conversation(g.conversationId)).assistant_state).not.toHaveProperty("rescheduleRef");
  });

  it("Antwort auf die Erinnerung: „verschieben“ startet die Umbuchung", async () => {
    const g = await guest("web");
    const bk = await book(g, 6);
    await sendBookingReminders(serviceDb(), config, before(bk.startsAt, 20));
    await send(a.businessId, g.conversationId, "Oh, das muss ich leider verschieben");
    expect((await messagesOf(g.conversationId)).at(-1)!.body).toMatch(/Gern, ich verschiebe/);
  });
});
