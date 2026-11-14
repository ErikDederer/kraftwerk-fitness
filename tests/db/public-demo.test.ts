import { afterAll, describe, expect, it } from "vitest";
import { applyDemoSeed } from "@/server/demo/apply-seed";
import { resetPublicDemoIfDue } from "@/server/demo/public-demo";
import { DEMO_BUSINESS_ID } from "@/server/demo/seed-data";
import { serviceDb } from "../support/db";

/** Öffentliche Demo: stündlicher Reset beim Zugang – nur wenn fällig, nie doppelt. */
const config = { publicDemo: { staffPassword: process.env.SEED_STAFF_PASSWORD ?? "tresen-demo-2026" } };
const seeds = async () => (await serviceDb().from("audit_events").select("id", { count: "exact", head: true }).eq("business_id", DEMO_BUSINESS_ID).eq("action", "demo.seeded")).count;

// Danach wieder der normale Ausgangszustand (relativ zu jetzt) – die E2E-Tests laufen auf denselben Demo-Daten
afterAll(async () => {
  await applyDemoSeed(serviceDb() as never, { now: new Date(), staffPassword: config.publicDemo.staffPassword });
});

describe("Reset der öffentlichen Demo", () => {
  it("ohne Schalter passiert nichts", async () => {
    expect(await resetPublicDemoIfDue(serviceDb() as never, {})).toBe(false);
  });

  it("fällig nach einer Stunde: Daten sind wieder im Ausgangszustand, Eingriffe von Besuchern sind weg", async () => {
    const db = serviceDb();
    // frisch zurücksetzen, damit der Ausgangszustand bekannt ist
    expect(await resetPublicDemoIfDue(db as never, config, new Date(Date.now() + 2 * 3_600_000))).toBe(true);
    const { data: before } = await db.from("businesses").select("name, assistant_enabled").eq("id", DEMO_BUSINESS_ID).single();
    await db.from("businesses").update({ name: "Von einem Besucher umbenannt", assistant_enabled: false }).eq("id", DEMO_BUSINESS_ID).throwOnError();

    // innerhalb der Stunde: kein Reset
    expect(await resetPublicDemoIfDue(db as never, config, new Date())).toBe(false);
    expect((await db.from("businesses").select("name").eq("id", DEMO_BUSINESS_ID).single()).data!.name).toBe("Von einem Besucher umbenannt");

    // nach einer Stunde: Reset; parallele Aufrufe teilen sich einen Lauf
    const later = new Date(Date.now() + 61 * 60_000);
    const results = await Promise.all([resetPublicDemoIfDue(db as never, config, later), resetPublicDemoIfDue(db as never, config, later)]);
    expect(results).toEqual([true, true]);
    expect((await db.from("businesses").select("name, assistant_enabled").eq("id", DEMO_BUSINESS_ID).single()).data).toEqual(before);
    expect(await seeds()).toBe(1);
  }, 60_000);
});
