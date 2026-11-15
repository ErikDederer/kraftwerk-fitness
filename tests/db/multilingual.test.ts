import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ModelAdapter, ModelContext } from "@/assistant/types";
import { cleanupFixtures, createBusinessFixture, serviceDb, TEST_PASSWORD, userDb, type BusinessFixture } from "../support/db";
import { conversation, messagesOf, scriptedModel, send, testConfig } from "../support/engine";

/** Aufgabe 51: Sprache der Kundin erkennen, speichern und für feste Texte und das Modell verwenden. */

let a: BusinessFixture;
beforeAll(async () => {
  a = await createBusinessFixture("lang");
});
afterAll(cleanupFixtures);

async function guest() {
  const db = serviceDb();
  const { data: contact } = await db.from("contacts").insert({ business_id: a.businessId, display_name: `Gast ${randomUUID().slice(0, 6)}`, source: "website" }).select("id").single().throwOnError();
  const { data: conv } = await db.from("conversations").insert({ business_id: a.businessId, contact_id: contact!.id, channel: "web" }).select("id").single().throwOnError();
  return { contactId: contact!.id, conversationId: conv!.id };
}
const last = async (conversationId: string) => (await messagesOf(conversationId)).at(-1)!;

describe("Sprache am Gespräch", () => {
  it("wird erkannt und gespeichert; kurze, mehrdeutige Nachrichten ändern sie nicht", async () => {
    const g = await guest();
    expect((await conversation(g.conversationId)).language).toBe("de");
    await send(a.businessId, g.conversationId, "Hello, what are your opening hours?");
    expect((await conversation(g.conversationId)).language).toBe("en");
    await send(a.businessId, g.conversationId, "ok");
    expect((await conversation(g.conversationId)).language).toBe("en");
    await send(a.businessId, g.conversationId, "Ich möchte doch lieber auf Deutsch schreiben, bitte");
    expect((await conversation(g.conversationId)).language).toBe("de");
  });

  it("das Modell erfährt die Sprache im Kontext", async () => {
    const g = await guest();
    let seen: ModelContext | undefined;
    const adapter: ModelAdapter = {
      name: "scripted",
      isExternal: false,
      async complete({ context }) {
        seen = context;
        return { type: "text", text: "Merhaba! Size nasıl yardımcı olabilirim?" };
      },
    };
    await send(a.businessId, g.conversationId, "Merhaba, randevu almak istiyorum", { adapter });
    expect(seen?.language).toBe("tr");
    // KI-Hinweis in der Sprache der Kundin vor der ersten Antwort
    expect((await last(g.conversationId)).body).toMatch(/^Merhaba, ben Tresa, .* dijital asistanıyım \(yapay zekâ\)\. Merhaba! Size nasıl/);
  });
});

describe("Feste Servertexte in der Sprache der Kundin", () => {
  it.each([
    ["en", "Please unsubscribe me", /we won't send you any more messages/],
    ["tr", "Lütfen bana mesaj atmayın", /başka mesaj göndermeyeceğiz/],
    ["ru", "Больше не пишите мне, пожалуйста", /больше не будем писать/],
    ["pl", "Proszę do mnie nie pisać", /nie będziemy już wysyłać/],
    ["uk", "Більше не пишіть мені, будь ласка", /більше не писатимемо/],
    ["ar", "لا ترسلوا لي رسائل", /لن نرسل إليك أي رسائل أخرى/],
  ])("Abmeldung (%s): deterministisch erkannt, bestätigt in dieser Sprache, Erlaubnis widerrufen", async (lang, text, reply) => {
    const g = await guest();
    expect(await send(a.businessId, g.conversationId, text)).toBe("opt_out_confirmed");
    expect((await last(g.conversationId)).body).toMatch(reply);
    expect((await conversation(g.conversationId)).language).toBe(lang);
    const { data } = await serviceDb().from("communication_permissions").select("status, source").eq("contact_id", g.contactId).eq("kind", "followup").single();
    expect(data).toEqual({ status: "revoked", source: "chat_opt_out" });
  });

  it("Gesundheitsangabe (ru): geht nicht an das Modell, Hinweis auf Russisch", async () => {
    const g = await guest();
    const adapter = scriptedModel([() => ({ type: "text", text: "sollte nie gesendet werden" })]);
    expect(await send(a.businessId, g.conversationId, "Здравствуйте, у меня болит спина после операции, можно заниматься?", { adapter })).toBe("health_notice");
    expect(adapter.calls).toBe(0);
    expect((await last(g.conversationId)).body).toMatch(/По вопросам здоровья я не могу давать рекомендации/);
    const flagged = (await messagesOf(g.conversationId)).find((m) => m.role === "customer")!;
    expect(flagged.meta).toMatchObject({ possible_health_data: true });
  });

  it("Übergabe (en): Wunsch per Ja, Text an die Kundin auf Englisch", async () => {
    const g = await guest();
    await send(a.businessId, g.conversationId, "Hello, do you offer gift vouchers for my sister?");
    // Demo-Modell: ehrlicher Hinweis, dass die Demo inhaltlich nur Deutsch kann
    expect((await last(g.conversationId)).body).toMatch(/In this demo I can only help in German for now\. Shall I connect you with our team\?/);
    expect(await send(a.businessId, g.conversationId, "Yes please")).toBe("handed_off");
    expect((await messagesOf(g.conversationId)).filter((m) => m.role === "assistant").at(-1)!.body).toMatch(/I'm passing your request on to our team/);
    expect((await conversation(g.conversationId)).status).toBe("team_required");
  });

  it("Buchung mit echtem Modell: „Evet“ gilt als ausdrückliche Zustimmung", async () => {
    const db = serviceDb();
    await db.from("availability").insert([1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ business_id: a.businessId, resource_id: a.resourceId, weekday, start_time: "08:00", end_time: "20:00" }))).throwOnError();
    const g = await guest();
    const day = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
    const search = scriptedModel([
      () => ({ type: "tool_calls", calls: [{ id: "1", name: "find_availability", arguments: JSON.stringify({ service: "probetraining", date_from: day, date_to: day, time_of_day: "any" }) }] }),
      () => ({ type: "tool_calls", calls: [{ id: "2", name: "select_slot", arguments: JSON.stringify({ slot_id: "S1" }) }] }),
      () => ({ type: "text", text: "Bunu sizin için kesin olarak ayırayım mı?" }),
    ]);
    await send(a.businessId, g.conversationId, "Merhaba, deneme antrenmanı için randevu almak istiyorum", { adapter: search });
    const confirm = scriptedModel([
      () => ({ type: "tool_calls", calls: [{ id: "3", name: "create_booking", arguments: JSON.stringify({ slot_id: "S1" }) }] }),
      () => ({ type: "text", text: "Tamamdır, randevunuz onaylandı." }),
    ]);
    await send(a.businessId, g.conversationId, "Evet", { adapter: confirm });
    const { data } = await db.from("bookings").select("status").eq("contact_id", g.contactId);
    expect(data).toEqual([{ status: "confirmed" }]);
  });
});

describe("Was der Betrieb von sich aus schickt", () => {
  it("Terminerinnerung in der Sprache des Gesprächs (Türkisch) – Datum auf Türkisch", async () => {
    const { sendBookingReminders } = await import("@/server/reminders");
    const db = serviceDb();
    const g = await guest();
    await send(a.businessId, g.conversationId, "Merhaba, randevu almak istiyorum");
    const startsAt = new Date(Date.now() + 5 * 86_400_000);
    startsAt.setUTCHours(9, 0, 0, 0);
    await db.from("bookings").insert({
      business_id: a.businessId, resource_id: a.resourceId, contact_id: g.contactId, service_id: a.serviceId, conversation_id: g.conversationId,
      starts_at: startsAt.toISOString(), ends_at: new Date(startsAt.getTime() + 30 * 60_000).toISOString(), idempotency_key: `lang:${randomUUID()}`,
      created_by: "staff", created_at: new Date(Date.now() - 5 * 86_400_000).toISOString(),
    }).throwOnError();
    await sendBookingReminders(db as never, testConfig(), new Date(startsAt.getTime() - 20 * 3_600_000));
    const body = (await last(g.conversationId)).body;
    expect(body).toMatch(/^Merhaba, ben Tresa, .* dijital asistanı \(yapay zekâ\)\. Kısa bir hatırlatma: Probetraining, /);
    expect(body).toMatch(/Kasım|Aralık|Ocak/);
    expect(body).not.toMatch(/Kurze Erinnerung|November|Dezember/);
  });
});

describe("Zugriff", () => {
  it("Team liest die Sprache, kann sie aber nicht direkt ändern", async () => {
    const g = await guest();
    await send(a.businessId, g.conversationId, "Dzień dobry, chciałabym umówić wizytę");
    const staff = await userDb(a.staffEmail, TEST_PASSWORD);
    expect((await staff.from("conversations").select("language").eq("id", g.conversationId).single()).data).toEqual({ language: "pl" });
    await staff.from("conversations").update({ language: "en" }).eq("id", g.conversationId);
    expect((await conversation(g.conversationId)).language).toBe("pl");
  });
});
