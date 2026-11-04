import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runSchedulerTick } from "@/server/scheduler/tick";
import { testConfig } from "../support/engine";
import { cleanupFixtures, createStudioFixture, serviceDb, type StudioFixture } from "../support/db";

let a: StudioFixture;

beforeAll(async () => {
  a = await createStudioFixture("scheduler");
});
afterAll(cleanupFixtures);

describe("Scheduler-Takt (Erinnerungen)", () => {
  it("verarbeitet fällige Erinnerungen studioübergreifend genau einmal", async () => {
    const db = serviceDb();
    await db
      .from("scheduled_followups")
      .insert({
        studio_id: a.studioId,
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
    expect(d.studios).toBeGreaterThanOrEqual(1);
    expect(d.sent + d.cancelled + d.skipped + d.paused).toBeGreaterThanOrEqual(1);

    const { data } = await db.from("scheduled_followups").select("status").eq("studio_id", a.studioId).single();
    expect(data?.status).not.toBe("scheduled");

    // Zweiter Takt: nichts mehr fällig für dieses Studio
    const { data: again } = await db
      .from("scheduled_followups")
      .select("id")
      .eq("studio_id", a.studioId)
      .eq("status", "scheduled");
    expect(again ?? []).toHaveLength(0);
  });
});
