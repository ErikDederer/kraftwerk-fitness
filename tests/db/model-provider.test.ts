import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cleanupFixtures, createBusinessFixture, serviceDb, userDb, type BusinessFixture } from "../support/db";
import { scriptedModel, send, testConfig } from "../support/engine";

/** Aufgabe 42: Modellwahl je Betrieb (Rechte) und Erfassung der Nutzung mit Cache-Tokens und Kosten. */
let a: BusinessFixture;
let b: BusinessFixture;
beforeAll(async () => {
  a = await createBusinessFixture("model-a");
  b = await createBusinessFixture("model-b");
});
afterAll(cleanupFixtures);

const provider = async (id: string) => (await serviceDb().from("businesses").select("assistant_provider").eq("id", id).single()).data!.assistant_provider;

describe("businesses.assistant_provider", () => {
  it("Inhaber·in setzt und entfernt; Team und fremder Betrieb nicht; nur bekannte Anbieter", async () => {
    const owner = await userDb(a.ownerEmail);
    const staff = await userDb(a.staffEmail);
    expect((await owner.from("businesses").update({ assistant_provider: "openai" }).eq("id", a.businessId).select("id")).data).toHaveLength(1);
    expect(await provider(a.businessId)).toBe("openai");
    await staff.from("businesses").update({ assistant_provider: "anthropic" }).eq("id", a.businessId);
    await owner.from("businesses").update({ assistant_provider: "anthropic" }).eq("id", b.businessId);
    expect(await provider(a.businessId)).toBe("openai");
    expect(await provider(b.businessId)).toBeNull();
    expect((await owner.from("businesses").update({ assistant_provider: "irgendwer" as never }).eq("id", a.businessId)).error).not.toBeNull();
    await owner.from("businesses").update({ assistant_provider: null }).eq("id", a.businessId);
    expect(await provider(a.businessId)).toBeNull();
  });
});

describe("Nutzung eines externen Modells", () => {
  it("Tokens inkl. Cache, cached_units und Kosten nach den Preisen des Anbieters", async () => {
    const adapter = scriptedModel([() => ({ type: "text", text: "Gern!", usage: { inputTokens: 100, outputTokens: 20, cacheReadTokens: 1800, cacheWriteTokens: 0 } })], true);
    // Name des Adapters bestimmt die Preisliste
    Object.assign(adapter, { name: "anthropic:claude-haiku-5-5" });
    const config = { ...testConfig(), costs: { model: { anthropic: { inputPerMTok: 1, outputPerMTok: 5, cacheReadPerMTok: 0.1 } } } };
    expect(await send(a.businessId, a.conversationId, "Was kostet das?", { adapter, config })).toBe("replied");
    const { data } = await serviceDb().from("usage_events").select("units, cached_units, cost_eur").eq("business_id", a.businessId).eq("kind", "model_call");
    // 100*1 + 20*5 + 1800*0.1 = 380 je 1 Mio. → 0,00038 €
    expect(data).toEqual([{ units: 1920, cached_units: 1800, cost_eur: 0.00038 }]);
  });
});
