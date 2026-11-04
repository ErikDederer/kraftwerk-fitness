import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cleanupFixtures, createStudioFixture, serviceDb, userDb, type StudioFixture } from "../support/db";
import { messagesOf, send } from "../support/engine";

let a: StudioFixture;
let b: StudioFixture;

beforeAll(async () => {
  a = await createStudioFixture("tenant-a");
  b = await createStudioFixture("tenant-b");
});
afterAll(cleanupFixtures);

describe("Studio-Einstellungen (Mandantenfähigkeit)", () => {
  it("Inhaber·in ändert Name, Assistenz und Anrede des eigenen Studios", async () => {
    const owner = await userDb(a.ownerEmail);
    const { data } = await owner
      .from("studios")
      .update({ name: "Studio A neu", assistant_name: "Kai", address_form: "sie" })
      .eq("id", a.studioId)
      .select("name, assistant_name, address_form");
    expect(data?.[0]).toEqual({ name: "Studio A neu", assistant_name: "Kai", address_form: "sie" });
  });

  it("Team-Rolle kann das Profil nicht ändern", async () => {
    const staff = await userDb(a.staffEmail);
    const { data } = await staff.from("studios").update({ assistant_name: "Hacker" }).eq("id", a.studioId).select("id");
    expect(data ?? []).toHaveLength(0);
  });

  it("fremdes Studio ist weder lesbar noch änderbar", async () => {
    const owner = await userDb(a.ownerEmail);
    const { data: read } = await owner.from("studios").select("id").eq("id", b.studioId);
    expect(read ?? []).toHaveLength(0);
    const { data: upd } = await owner.from("studios").update({ assistant_name: "Fremd" }).eq("id", b.studioId).select("id");
    expect(upd ?? []).toHaveLength(0);
    const { data: s } = await serviceDb().from("studios").select("assistant_name").eq("id", b.studioId).single();
    expect(s?.assistant_name).toBe("Tresa");
  });

  it("slug ist für Nutzer nicht änderbar (Spaltenrechte)", async () => {
    const owner = await userDb(a.ownerEmail);
    const { error } = await owner.from("studios").update({ slug: "anderer-slug" }).eq("id", a.studioId);
    expect(error).not.toBeNull();
  });

  it("ungültiger Assistenzname wird von der Datenbank abgelehnt", async () => {
    const { error } = await serviceDb().from("studios").update({ assistant_name: "<script>" }).eq("id", a.studioId);
    expect(error).not.toBeNull();
  });

  it("Engine nutzt Name und Anrede des Studios", async () => {
    await serviceDb().from("studios").update({ name: "Studio A neu", assistant_name: "Kai", address_form: "sie" }).eq("id", a.studioId).throwOnError();
    await send(a.studioId, a.conversationId, "Bitte keine weiteren Nachrichten.");
    const msgs = await messagesOf(a.conversationId);
    const reply = msgs.filter((m) => m.role === "assistant").at(-1)!.body;
    expect(reply).toContain("Kai, die digitale Assistenz (KI) von Studio A neu");
    expect(reply).toContain("Ihnen");
  });
});
