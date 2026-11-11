import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { berlinToUtc } from "@/lib/time";
import type { EmailMessage, EmailSender } from "@/server/email/mailer";
import { collectWeeklyStats, previousWeek, sendWeeklyReports } from "@/server/reports/weekly";
import { anonDb, cleanupFixtures, createBusinessFixture, serviceDb, TEST_PASSWORD, userDb, type BusinessFixture } from "../support/db";
import { testConfig } from "../support/engine";

/** Aufgabe 54: Wochenbericht – montags, einmal je Woche, nur Zahlen, nur an die Leitung. */

const config = testConfig();
// Montag, 16.11.2026 – berichtet wird über 9.–15.11.
const monday = berlinToUtc("2026-11-16", "08:00");
const inWeek = (day: string, hm = "12:00") => berlinToUtc(day, hm).toISOString();
let a: BusinessFixture;
let b: BusinessFixture;
const SECRET_NAME = "Geheimname Wochenbericht";

function recorder(fail = false) {
  const sent: EmailMessage[] = [];
  const sender: EmailSender = {
    async send(m) {
      if (fail) throw new Error("smtp down");
      sent.push(m);
    },
  } as EmailSender;
  return { sent, sender, mine: (fx: BusinessFixture) => sent.filter((m) => m.to.includes(fx.ownerEmail)) };
}

beforeAll(async () => {
  a = await createBusinessFixture("week-a");
  b = await createBusinessFixture("week-b");
  const db = serviceDb();
  await db.from("businesses").update({ savings_minutes_per_reply: 3, savings_hourly_rate_eur: 20 }).eq("id", a.businessId).throwOnError();
  // Die Nachricht „Hallo“ der Fixtures liegt weit vor der berichteten Woche
  await db.from("messages").update({ created_at: "2026-01-05T10:00:00Z" }).in("business_id", [a.businessId, b.businessId]).throwOnError();
  await db.from("contacts").update({ display_name: SECRET_NAME }).eq("id", a.contactId).throwOnError();
  // Aktivität in der Woche:
  await db.from("messages").insert([
    { business_id: a.businessId, conversation_id: a.conversationId, role: "customer", body: "Frage 1", created_at: inWeek("2026-11-10") },
    { business_id: a.businessId, conversation_id: a.conversationId, role: "assistant", body: "Antwort 1", created_at: inWeek("2026-11-10", "12:01") },
    { business_id: a.businessId, conversation_id: a.conversationId, role: "assistant", body: "Antwort 2", created_at: inWeek("2026-11-11") },
    // außerhalb der Woche
    { business_id: a.businessId, conversation_id: a.conversationId, role: "assistant", body: "zu spät", created_at: inWeek("2026-11-16", "07:00") },
  ]).throwOnError();
  // Testkontakt zählt nicht
  const { data: test } = await db.from("contacts").insert({ business_id: a.businessId, display_name: "Testchat", source: "website", is_test: true }).select("id").single().throwOnError();
  const { data: testConv } = await db.from("conversations").insert({ business_id: a.businessId, contact_id: test!.id, status: "team_required" }).select("id").single().throwOnError();
  await db.from("messages").insert({ business_id: a.businessId, conversation_id: testConv!.id, role: "customer", body: "Test", created_at: inWeek("2026-11-12") }).throwOnError();
  // eine Buchung durch die Assistentin, eine durch das Team; eine wartende Übergabe
  for (const [i, by] of ["assistant", "staff"].entries()) {
    await db.from("bookings").insert({
      business_id: a.businessId, resource_id: a.resourceId, contact_id: a.contactId, service_id: a.serviceId,
      starts_at: inWeek("2026-11-20", `1${i}:00`), ends_at: inWeek("2026-11-20", `1${i}:30`), idempotency_key: `week:${randomUUID()}`, created_by: by, created_at: inWeek("2026-11-13"),
    }).throwOnError();
  }
  await db.from("conversations").update({ status: "team_required" }).eq("id", a.conversationId).throwOnError();
});
afterAll(cleanupFixtures);

describe("Kennzahlen", () => {
  it("zählen nur die Vorwoche und keine Testkontakte", async () => {
    const week = previousWeek(monday);
    expect(week).toMatchObject({ weekStart: "2026-11-09", label: "9. November bis 15. November" });
    const stats = await collectWeeklyStats(serviceDb() as never, a.businessId, week.from, week.to, { minutesPerReply: 3, hourlyRateEur: 20 });
    expect(stats).toEqual({ conversations: 1, assistantReplies: 2, bookings: 2, bookingsByAssistant: 1, inquiries: 0, openHandoffs: 1, savedMinutes: 6, savedEur: 2 });
  });
});

describe("Versand", () => {
  it("nur montags ab 7 Uhr; ohne SMTP wird nichts verschickt und nichts gemerkt", async () => {
    const r = recorder();
    expect(await sendWeeklyReports(serviceDb() as never, config, berlinToUtc("2026-11-17", "08:00"), r.sender)).toEqual({ outside_window: 1 });
    expect(await sendWeeklyReports(serviceDb() as never, config, berlinToUtc("2026-11-16", "06:30"), r.sender)).toEqual({ outside_window: 1 });
    expect(await sendWeeklyReports(serviceDb() as never, config, monday, null)).toEqual({ smtp_not_configured: 1 });
    expect(r.sent).toHaveLength(0);
    expect((await serviceDb().from("weekly_reports").select("week_start").eq("business_id", a.businessId)).data).toHaveLength(0);
  });

  it("Versand schlägt fehl: nichts gemerkt, der nächste Takt versucht es erneut", async () => {
    const broken = recorder(true);
    const r = await sendWeeklyReports(serviceDb() as never, config, monday, broken.sender);
    expect(r.failed).toBeGreaterThanOrEqual(1);
    expect((await serviceDb().from("weekly_reports").select("week_start").eq("business_id", a.businessId)).data).toHaveLength(0);
  });

  it("ein Bericht je Betrieb und Woche an Inhaber·in – nur Zahlen, kein Name, kein Nachrichtentext", async () => {
    const r = recorder();
    await sendWeeklyReports(serviceDb() as never, config, monday, r.sender);
    const mails = r.mine(a);
    expect(mails).toHaveLength(1);
    const mail = mails[0];
    expect(mail.to).toEqual([a.ownerEmail]);
    expect(mail.subject).toBe("Tresen AI: Deine Woche (9. November bis 15. November)");
    expect(mail.text).toMatch(/1 Gespräch mit Kund·innen – .* hat 2 Antworten für dich geschrieben\./);
    expect(mail.text).toMatch(/2 neue Termine, davon 1 direkt im Chat gebucht\./);
    expect(mail.text).toMatch(/etwa 6 Minuten gespart \(rund 2,00\s€\)/);
    expect(mail.text).toMatch(/1 Gespräch wartet gerade auf dein Team\./);
    expect(mail.text).toMatch(/\/gespraeche/);
    for (const part of [mail.subject, mail.text, mail.html ?? ""]) {
      expect(part).not.toContain(SECRET_NAME);
      expect(part).not.toContain("Frage 1");
      expect(part).not.toContain("Antwort 1");
    }
    // Betrieb ohne Aktivität: kein Bericht, aber gemerkt
    expect(r.mine(b)).toHaveLength(0);
    expect((await serviceDb().from("weekly_reports").select("status").eq("business_id", b.businessId).single()).data).toEqual({ status: "empty" });

    // zweiter Takt am selben Montag: nichts doppelt
    await sendWeeklyReports(serviceDb() as never, config, berlinToUtc("2026-11-16", "09:00"), r.sender);
    expect(r.mine(a)).toHaveLength(1);
  });

  it("abbestellt: kein Bericht", async () => {
    const db = serviceDb();
    await db.from("businesses").update({ weekly_report_enabled: false }).eq("id", a.businessId).throwOnError();
    const r = recorder();
    await sendWeeklyReports(db as never, config, berlinToUtc("2026-11-23", "08:00"), r.sender);
    expect(r.mine(a)).toHaveLength(0);
    await db.from("businesses").update({ weekly_report_enabled: true }).eq("id", a.businessId).throwOnError();
  });
});

describe("Zugriff", () => {
  it("Merker nur lesbar fürs eigene Team; Kennzahlen-Funktion nur für den Server", async () => {
    const staff = await userDb(a.staffEmail, TEST_PASSWORD);
    const other = await userDb(b.ownerEmail, TEST_PASSWORD);
    expect((await staff.from("weekly_reports").select("week_start").eq("business_id", a.businessId)).data).toHaveLength(1);
    expect((await other.from("weekly_reports").select("week_start").eq("business_id", a.businessId)).data).toHaveLength(0);
    expect((await anonDb().from("weekly_reports").select("week_start")).data ?? []).toHaveLength(0);
    expect((await staff.from("weekly_reports").insert({ business_id: a.businessId, week_start: "2026-01-05" }).select()).error).not.toBeNull();
    await staff.from("weekly_reports").delete().eq("business_id", a.businessId);
    expect((await serviceDb().from("weekly_reports").select("week_start").eq("business_id", a.businessId)).data).toHaveLength(1);
    expect((await staff.rpc("weekly_report_stats", { p_business_id: a.businessId, p_from: monday.toISOString(), p_to: monday.toISOString() })).error).not.toBeNull();
    await staff.from("businesses").update({ weekly_report_enabled: false }).eq("id", a.businessId);
    expect((await serviceDb().from("businesses").select("weekly_report_enabled").eq("id", a.businessId).single()).data!.weekly_report_enabled).toBe(true);
  });
});
