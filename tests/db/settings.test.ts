import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cleanupFixtures, createStudioFixture, serviceDb, userDb, type StudioFixture } from "../support/db";
import { conversation, messagesOf, send } from "../support/engine";

let a: StudioFixture;

beforeAll(async () => {
  a = await createStudioFixture("settings");
});
afterAll(cleanupFixtures);

async function newConversation() {
  const db = serviceDb();
  const { data: contact } = await db.from("contacts").insert({ studio_id: a.studioId, display_name: "Einstellungen", source: "website" }).select("id").single().throwOnError();
  const { data: conv } = await db.from("conversations").insert({ studio_id: a.studioId, contact_id: contact.id }).select("id").single().throwOnError();
  return { contactId: contact.id, conversationId: conv.id };
}

describe("Schalter in Wissen & Regeln", () => {
  it("Assistenz aus → Eingangsbestätigung und Übergabe an das Team", async () => {
    const owner = await userDb(a.ownerEmail);
    await owner.from("studios").update({ assistant_enabled: false }).eq("id", a.studioId).throwOnError();
    const { conversationId } = await newConversation();
    expect(await send(a.studioId, conversationId, "Was kostet das?")).toBe("assistant_disabled");
    expect((await conversation(conversationId)).status).toBe("team_required");
    expect((await messagesOf(conversationId)).some((m) => m.body.includes("Unser Team meldet sich"))).toBe(true);
    await owner.from("studios").update({ assistant_enabled: true }).eq("id", a.studioId).throwOnError();
  });

  it("Erinnerungen aus → keine Einwilligungsfrage", async () => {
    const owner = await userDb(a.ownerEmail);
    await owner.from("studios").update({ followup_enabled: false }).eq("id", a.studioId).throwOnError();
    const { conversationId } = await newConversation();
    await send(a.studioId, conversationId, "Was kostet eine Mitgliedschaft?");
    await send(a.studioId, conversationId, "Ja, schick mir den Link.");
    const msgs = await messagesOf(conversationId);
    expect(msgs.some((m) => m.body.includes("/mitgliedschaft/"))).toBe(true);
    expect(msgs.some((m) => m.body.includes("Darf ich dich in 24 Stunden"))).toBe(false);
    await owner.from("studios").update({ followup_enabled: true }).eq("id", a.studioId).throwOnError();
  });

  it("Team-Rolle kann Schalter nicht ändern", async () => {
    const staff = await userDb(a.staffEmail);
    const { data } = await staff.from("studios").update({ assistant_enabled: false }).eq("id", a.studioId).select("id");
    expect(data ?? []).toHaveLength(0);
    const { data: s } = await serviceDb().from("studios").select("assistant_enabled").eq("id", a.studioId).single();
    expect(s?.assistant_enabled).toBe(true);
  });

  it("fehlende Information wird nicht erfunden", async () => {
    // Fixture hat kein Wissen zu „address“
    const { conversationId } = await newConversation();
    await send(a.studioId, conversationId, "Wie ist eure Adresse?");
    const last = (await messagesOf(conversationId)).at(-1)!.body;
    expect(last).toContain("keine verlässliche Information");
  });
});
