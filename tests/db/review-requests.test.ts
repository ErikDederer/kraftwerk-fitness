import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDaysYmd, berlinToUtc, berlinYmd } from "@/lib/time";
import { sendReviewRequests } from "@/server/reviews";
import { cleanupFixtures, createBusinessFixture, serviceDb, TEST_PASSWORD, userDb, type BusinessFixture } from "../support/db";
import { conversation, messagesOf, send, testConfig } from "../support/engine";

/** Aufgabe 53: Bewertungsbitte – Standard aus, nur mit Einwilligung, nie nach Abmeldung, höchstens eine je Buchung. */

const today = berlinYmd(new Date());
const HOUR = 3_600_000;
const URL = "https://bewertung.example.test/studio";
const config = testConfig();
let a: BusinessFixture;
let b: BusinessFixture;

beforeAll(async () => {
  a = await createBusinessFixture("rev-a");
  b = await createBusinessFixture("rev-b");
  const db = serviceDb();
  await db
    .from("availability")
    .insert([a, b].flatMap((fx) => [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ business_id: fx.businessId, resource_id: fx.resourceId, weekday, start_time: "08:00", end_time: "20:00" }))))
    .throwOnError();
  await db.from("businesses").update({ review_request_enabled: true, review_url: URL }).eq("id", a.businessId).throwOnError();
});
afterAll(cleanupFixtures);

async function guest(fx: BusinessFixture = a) {
  const db = serviceDb();
  const { data: contact } = await db.from("contacts").insert({ business_id: fx.businessId, display_name: `Noa ${randomUUID().slice(0, 6)}`, source: "website" }).select("id").single().throwOnError();
  const { data: conv } = await db.from("conversations").insert({ business_id: fx.businessId, contact_id: contact!.id, channel: "web" }).select("id").single().throwOnError();
  return { contactId: contact!.id, conversationId: conv!.id };
}
type Guest = Awaited<ReturnType<typeof guest>>;

let n = 0;
/** Bucht im Chat einen Termin und gibt die Buchung zurück. */
async function bookViaChat(g: Guest, fx: BusinessFixture = a) {
  n += 1;
  const day = addDaysYmd(today, 3 + n);
  const [y, m, d] = day.split("-");
  await send(fx.businessId, g.conversationId, `Ich möchte ein Probetraining am ${Number(d)}.${Number(m)}.${y} um 10 Uhr buchen`);
  await send(fx.businessId, g.conversationId, "1");
  await send(fx.businessId, g.conversationId, "Ja");
  const { data } = await serviceDb().from("bookings").select("id, ends_at").eq("contact_id", g.contactId).order("created_at", { ascending: false }).limit(1).single();
  return { id: data!.id, endsAt: new Date(data!.ends_at) };
}
const after = (endsAt: Date, hours: number) => new Date(endsAt.getTime() + hours * HOUR);
const requests = async (g: Guest) => (await messagesOf(g.conversationId)).filter((m) => (m.meta as { kind?: string } | null)?.kind === "review_request");
const reviewOf = async (id: string) => (await serviceDb().from("bookings").select("review_status").eq("id", id).single()).data!.review_status;
const last = async (g: Guest) => (await messagesOf(g.conversationId)).at(-1)!.body;

describe("Einwilligung im Chat", () => {
  it("Standard aus: keine Frage, keine Bitte", async () => {
    const g = await guest(b);
    const bk = await bookViaChat(g, b);
    expect(await last(g)).toMatch(/ist bestätigt/);
    expect((await conversation(g.conversationId)).assistant_state).not.toHaveProperty("awaiting");
    const r = await sendReviewRequests(serviceDb(), config, after(bk.endsAt, 3));
    expect(r).toMatchObject({ sent: 0, businesses: 0 });
  });

  it("eingeschaltet: nach der Buchung fragt der Server einmal; „Ja“ wird mit Beleg gespeichert", async () => {
    const g = await guest();
    await bookViaChat(g);
    expect(await last(g)).toMatch(/Darf ich dich nach deinem Termin einmal um eine Bewertung bitten\?/);
    expect((await conversation(g.conversationId)).assistant_state).toMatchObject({ awaiting: "review_consent" });
    await send(a.businessId, g.conversationId, "Ja gern");
    expect(await last(g)).toMatch(/Ich melde mich nach dem Termin einmal mit dem Link/);
    const { data } = await serviceDb().from("communication_permissions").select("status, source, evidence_message_id").eq("contact_id", g.contactId).eq("kind", "review").single();
    expect(data).toMatchObject({ status: "granted", source: "chat_consent" });
    expect(data!.evidence_message_id).not.toBeNull();

    // bei der nächsten Buchung wird nicht noch einmal gefragt
    await bookViaChat(g);
    expect(await last(g)).toMatch(/ist bestätigt/);
  });

  it("„Nein“: gespeichert, keine Bitte, keine erneute Frage", async () => {
    const g = await guest();
    const bk = await bookViaChat(g);
    await send(a.businessId, g.conversationId, "Nein danke");
    expect(await last(g)).toMatch(/ich frage nicht nach einer Bewertung/);
    await sendReviewRequests(serviceDb(), config, after(bk.endsAt, 3));
    expect(await requests(g)).toHaveLength(0);
    expect(await reviewOf(bk.id)).toBe("skipped");
    await bookViaChat(g);
    expect(await last(g)).toMatch(/ist bestätigt/);
  });

  it("keine Antwort auf die Frage: keine Einwilligung, keine Bitte", async () => {
    const g = await guest();
    const bk = await bookViaChat(g);
    await send(a.businessId, g.conversationId, "Was kostet eine Mitgliedschaft?");
    expect((await serviceDb().from("communication_permissions").select("id").eq("contact_id", g.contactId).eq("kind", "review")).data).toHaveLength(0);
    await sendReviewRequests(serviceDb(), config, after(bk.endsAt, 3));
    expect(await requests(g)).toHaveLength(0);
  });
});

describe("Bitte nach dem Termin", () => {
  it("zwischen 2 und 48 Stunden nach dem Termin, genau einmal, mit dem Link aus den Einstellungen", async () => {
    const g = await guest();
    const bk = await bookViaChat(g);
    await send(a.businessId, g.conversationId, "Ja");
    await sendReviewRequests(serviceDb(), config, after(bk.endsAt, 1));
    expect(await requests(g)).toHaveLength(0);

    const r = await sendReviewRequests(serviceDb(), config, after(bk.endsAt, 3));
    expect(r.sent).toBe(1);
    const msgs = await requests(g);
    expect(msgs).toHaveLength(1);
    expect(msgs[0].body).toMatch(/digitale Assistenz \(KI\)/);
    expect(msgs[0].body).toContain(URL);
    expect(await reviewOf(bk.id)).toBe("sent");
    await sendReviewRequests(serviceDb(), config, after(bk.endsAt, 5));
    expect(await requests(g)).toHaveLength(1);
  });

  it("höchstens eine Bitte je Person in 90 Tagen", async () => {
    const g = await guest();
    const first = await bookViaChat(g);
    await send(a.businessId, g.conversationId, "Ja");
    const second = await bookViaChat(g);
    await sendReviewRequests(serviceDb(), config, after(first.endsAt, 3));
    await sendReviewRequests(serviceDb(), config, after(second.endsAt, 3));
    expect(await requests(g)).toHaveLength(1);
    expect(await reviewOf(second.id)).toBe("skipped");
  });

  it("nach Abmeldung, bei abgesagtem Termin oder ausgeschalteter Einstellung: keine Bitte", async () => {
    const db = serviceDb();
    const optedOut = await guest();
    const bk1 = await bookViaChat(optedOut);
    await send(a.businessId, optedOut.conversationId, "Ja");
    await send(a.businessId, optedOut.conversationId, "Stopp");
    const cancelled = await guest();
    const bk2 = await bookViaChat(cancelled);
    await send(a.businessId, cancelled.conversationId, "Ja");
    await db.from("bookings").update({ status: "cancelled", cancelled_at: new Date().toISOString() }).eq("id", bk2.id).throwOnError();
    await sendReviewRequests(db, config, after(bk1.endsAt, 3));
    await sendReviewRequests(db, config, after(bk2.endsAt, 3));
    expect(await requests(optedOut)).toHaveLength(0);
    expect(await requests(cancelled)).toHaveLength(0);

    const off = await guest();
    const bk3 = await bookViaChat(off);
    await send(a.businessId, off.conversationId, "Ja");
    await db.from("businesses").update({ review_request_enabled: false }).eq("id", a.businessId).throwOnError();
    await sendReviewRequests(db, config, after(bk3.endsAt, 3));
    expect((await db.rpc("send_review_request", { p_business_id: a.businessId, p_booking_id: bk3.id, p_now: after(bk3.endsAt, 3).toISOString(), p_body: "x" })).data).toBe("disabled");
    expect(await requests(off)).toHaveLength(0);
    await db.from("businesses").update({ review_request_enabled: true }).eq("id", a.businessId).throwOnError();
  });
});

describe("Zugriff", () => {
  it("Funktionen nur für den Server; Link muss https sein; Team kann die Einstellung nicht direkt ändern", async () => {
    const owner = await userDb(a.ownerEmail, TEST_PASSWORD);
    const g = await guest();
    expect((await owner.rpc("send_review_request", { p_business_id: a.businessId, p_booking_id: randomUUID(), p_now: new Date().toISOString(), p_body: "x" })).error).not.toBeNull();
    expect((await owner.rpc("review_record_consent", { p_business_id: a.businessId, p_contact_id: g.contactId, p_conversation_id: g.conversationId, p_message_id: randomUUID(), p_granted: true })).error).not.toBeNull();
    expect((await serviceDb().from("businesses").update({ review_url: "http://unsicher.example.test" }).eq("id", a.businessId)).error).not.toBeNull();
    await owner.from("businesses").update({ review_url: "https://anders.example.test/x" }).eq("id", a.businessId);
    expect((await owner.from("businesses").select("review_request_enabled, review_url").eq("id", a.businessId).single()).data).toEqual({ review_request_enabled: true, review_url: URL });
  });
});
