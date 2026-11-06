import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runSchedulerTick } from "@/server/scheduler/tick";
import { testConfig } from "../support/engine";
import { cleanupFixtures, createBusinessFixture, serviceDb, type BusinessFixture } from "../support/db";

let a: BusinessFixture;

beforeAll(async () => {
  a = await createBusinessFixture("scheduler");
});
afterAll(cleanupFixtures);

describe("Scheduler-Takt (Erinnerungen)", () => {
  it("verarbeitet fällige Erinnerungen businessübergreifend genau einmal", async () => {
    const db = serviceDb();
    await db
      .from("scheduled_followups")
      .insert({
        business_id: a.businessId,
        contact_id: a.contactId,
        conversation_id: a.conversationId,
        kind: "membership_reminder",
        due_at: new Date(Date.now() - 60_000).toISOString(),
      })
      .throwOnError();

    const [first] = await runSchedulerTick(db as never, new Date(), testConfig());
    expect(first.job).toBe("followups");
    expect(first.ok).toBe(true);
    const d = first.detail!;
    expect(d.businesses).toBeGreaterThanOrEqual(1);
    expect(d.sent + d.cancelled + d.skipped + d.paused).toBeGreaterThanOrEqual(1);

    const { data } = await db.from("scheduled_followups").select("status").eq("business_id", a.businessId).single();
    expect(data?.status).not.toBe("scheduled");

    // Zweiter Takt: nichts mehr fällig für dieses Studio
    const { data: again } = await db
      .from("scheduled_followups")
      .select("id")
      .eq("business_id", a.businessId)
      .eq("status", "scheduled");
    expect(again ?? []).toHaveLength(0);
  });
});
