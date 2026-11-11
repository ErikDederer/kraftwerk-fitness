import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cleanupFixtures, createBusinessFixture, serviceDb, userDb, type BusinessFixture } from "../support/db";

/** Aufgabe 38: Den Vergleichswert darf nur Inhaber·in/Admin des eigenen Betriebs setzen. */
let a: BusinessFixture;
let b: BusinessFixture;
beforeAll(async () => {
  a = await createBusinessFixture("cc-a");
  b = await createBusinessFixture("cc-b");
});
afterAll(cleanupFixtures);

const value = async (id: string) => (await serviceDb().from("businesses").select("savings_comparison_monthly_eur").eq("id", id).single()).data!.savings_comparison_monthly_eur;

describe("Vergleichswert (businesses.savings_comparison_monthly_eur)", () => {
  it("Inhaber·in setzt und entfernt; Team und fremde Betriebe nicht; nur plausible Beträge", async () => {
    const owner = await userDb(a.ownerEmail);
    const staff = await userDb(a.staffEmail);
    expect((await owner.from("businesses").update({ savings_comparison_monthly_eur: 520 }).eq("id", a.businessId).select("id")).data).toHaveLength(1);
    expect(Number(await value(a.businessId))).toBe(520);
    await staff.from("businesses").update({ savings_comparison_monthly_eur: 1 }).eq("id", a.businessId);
    await owner.from("businesses").update({ savings_comparison_monthly_eur: 1 }).eq("id", b.businessId);
    expect(Number(await value(a.businessId))).toBe(520);
    expect(await value(b.businessId)).toBeNull();
    expect((await owner.from("businesses").update({ savings_comparison_monthly_eur: -5 }).eq("id", a.businessId)).error).not.toBeNull();
    expect((await owner.from("businesses").update({ savings_comparison_monthly_eur: null }).eq("id", a.businessId).select("id")).data).toHaveLength(1);
    expect(await value(a.businessId)).toBeNull();
  });
});
