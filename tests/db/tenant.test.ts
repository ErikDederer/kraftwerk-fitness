import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cleanupFixtures, createBusinessFixture, serviceDb, userDb, type BusinessFixture } from "../support/db";
import { messagesOf, send } from "../support/engine";

let a: BusinessFixture;
let b: BusinessFixture;

beforeAll(async () => {
  a = await createBusinessFixture("tenant-a");
  b = await createBusinessFixture("tenant-b");
});
afterAll(cleanupFixtures);

describe("Studio-Einstellungen (Mandantenfähigkeit)", () => {
  it("Inhaber·in ändert Name, Assistenz und Anrede des eigenen Studios", async () => {
    const owner = await userDb(a.ownerEmail);
    const { data } = await owner
      .from("businesses")
      .update({ name: "Studio A neu", assistant_name: "Kai", address_form: "sie" })
      .eq("id", a.businessId)
      .select("name, assistant_name, address_form");
    expect(data?.[0]).toEqual({ name: "Studio A neu", assistant_name: "Kai", address_form: "sie" });
  });

  it("Team-Rolle kann das Profil nicht ändern", async () => {
    const staff = await userDb(a.staffEmail);
    const { data } = await staff.from("businesses").update({ assistant_name: "Hacker" }).eq("id", a.businessId).select("id");
    expect(data ?? []).toHaveLength(0);
  });

  it("fremdes Studio ist weder lesbar noch änderbar", async () => {
    const owner = await userDb(a.ownerEmail);
    const { data: read } = await owner.from("businesses").select("id").eq("id", b.businessId);
    expect(read ?? []).toHaveLength(0);
    const { data: upd } = await owner.from("businesses").update({ assistant_name: "Fremd" }).eq("id", b.businessId).select("id");
    expect(upd ?? []).toHaveLength(0);
    const { data: s } = await serviceDb().from("businesses").select("assistant_name").eq("id", b.businessId).single();
    expect(s?.assistant_name).toBe("Tresa");
  });

  it("slug ist für Nutzer nicht änderbar (Spaltenrechte)", async () => {
    const owner = await userDb(a.ownerEmail);
    const { error } = await owner.from("businesses").update({ slug: "anderer-slug" }).eq("id", a.businessId);
    expect(error).not.toBeNull();
  });

  it("ungültiger Assistenzname wird von der Datenbank abgelehnt", async () => {
    const { error } = await serviceDb().from("businesses").update({ assistant_name: "<script>" }).eq("id", a.businessId);
    expect(error).not.toBeNull();
  });

  it("Engine nutzt Name und Anrede des Studios", async () => {
    await serviceDb().from("businesses").update({ name: "Studio A neu", assistant_name: "Kai", address_form: "sie" }).eq("id", a.businessId).throwOnError();
    await send(a.businessId, a.conversationId, "Bitte keine weiteren Nachrichten.");
    const msgs = await messagesOf(a.conversationId);
    const reply = msgs.filter((m) => m.role === "assistant").at(-1)!.body;
    expect(reply).toContain("Kai, die digitale Assistenz (KI) von Studio A neu");
    expect(reply).toContain("Ihnen");
  });
});
