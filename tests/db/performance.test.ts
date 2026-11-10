import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cleanupFixtures, createBusinessFixture, serviceDb, userDb, type BusinessFixture, type TestDb } from "../support/db";

/** Aufgabe 32: Keyset-Seiten, vorberechnete Vorschau, Zähl-RPCs und RLS nach der Umstellung auf Mengenprüfung. */

let a: BusinessFixture;
let b: BusinessFixture;
let staffA: TestDb;
let staffB: TestDb;

beforeAll(async () => {
  a = await createBusinessFixture("perf-a");
  b = await createBusinessFixture("perf-b");
  staffA = await userDb(a.staffEmail);
  staffB = await userDb(b.staffEmail);
  // 120 Nachrichten, teils mit identischem Zeitstempel (Tiebreaker id muss greifen)
  const base = Date.parse("2026-10-01T10:00:00Z");
  const rows = Array.from({ length: 120 }, (_, i) => ({
    business_id: a.businessId,
    conversation_id: a.conversationId,
    role: i % 2 ? "assistant" : "customer",
    body: `Seite ${i}`,
    created_at: new Date(base + Math.floor(i / 3) * 1000).toISOString(),
  }));
  await serviceDb().from("messages").insert(rows).throwOnError();
});

afterAll(async () => {
  await cleanupFixtures();
});

describe("messages_page (Keyset)", () => {
  it("liefert alle Nachrichten genau einmal, neueste zuerst, ohne OFFSET", async () => {
    const seen: string[] = [];
    let cursor: { at: string; id: string } | null = null;
    for (let i = 0; i < 10; i++) {
      const res: { data: { id: string; created_at: string }[] | null; error: unknown } = await staffA.rpc("messages_page", {
        p_conversation_id: a.conversationId,
        p_before_created_at: cursor?.at,
        p_before_id: cursor?.id,
        p_limit: 50,
      });
      const { data, error } = res;
      expect(error).toBeNull();
      if (!data!.length) break;
      seen.push(...data!.map((m) => m.id));
      const last: { id: string; created_at: string } = data!.at(-1)!;
      cursor = { at: last.created_at, id: last.id };
      if (data!.length < 50) break;
    }
    expect(seen).toHaveLength(121); // 120 + „Hallo“ aus der Fixture
    expect(new Set(seen).size).toBe(121);
  });

  it("messages_after liefert nur Neueres, älteste zuerst", async () => {
    const { data: page } = await staffA.rpc("messages_page", { p_conversation_id: a.conversationId, p_limit: 3 });
    const third = page![2];
    const { data } = await staffA.rpc("messages_after", { p_conversation_id: a.conversationId, p_after_created_at: third.created_at, p_after_id: third.id });
    expect(data!.map((m) => m.id)).toEqual([page![1].id, page![0].id]);
  });

  it("RLS: fremder Betrieb sieht über die RPC nichts", async () => {
    const { data } = await staffB.rpc("messages_page", { p_conversation_id: a.conversationId, p_limit: 50 });
    expect(data).toEqual([]);
  });
});

describe("Vorberechnete Felder", () => {
  it("Gespräch kennt letzte Nachricht und erste Rolle; Anonymisierung leert die Vorschau", async () => {
    const { data: conv } = await staffA.from("conversations").select("last_message_preview, last_message_role, first_message_role").eq("id", a.conversationId).single();
    expect(conv?.first_message_role).toBe("customer");
    expect(conv?.last_message_preview).toMatch(/^Seite \d+$/);
    await serviceDb().from("messages").update({ body: "[entfernt]" }).eq("conversation_id", a.conversationId).throwOnError();
    const { data: after } = await staffA.from("conversations").select("last_message_preview").eq("id", a.conversationId).single();
    expect(after?.last_message_preview).toBe("[entfernt]");
  });

  it("Suchspalte folgt Name und Telefon", async () => {
    await serviceDb().from("contacts").update({ display_name: "Zora Quast", phone: "+4915100000042" }).eq("id", a.contactId).throwOnError();
    const { data } = await staffA.from("contacts").select("id").eq("business_id", a.businessId).ilike("search_text", "%quast%");
    expect(data?.map((d) => d.id)).toEqual([a.contactId]);
    const { data: byPhone } = await staffA.from("contacts").select("id").eq("business_id", a.businessId).ilike("search_text", "%00000042%");
    expect(byPhone?.map((d) => d.id)).toEqual([a.contactId]);
  });
});

describe("Zähl-RPCs (prüfen die Mitgliedschaft selbst)", () => {
  it("Mitglied bekommt Zahlen, Fremde einen Berechtigungsfehler", async () => {
    const own = await staffA.rpc("contact_counts", { p_business_id: a.businessId });
    expect(own.error).toBeNull();
    expect((own.data as Record<string, number>).all).toBe(1);
    const foreign = await staffB.rpc("contact_counts", { p_business_id: a.businessId });
    expect(foreign.error?.code).toBe("42501");
    const overview = await staffB.rpc("overview_counts", {
      p_business_id: a.businessId,
      p_since7: new Date(0).toISOString(),
      p_since30: new Date(0).toISOString(),
      p_since_month: new Date(0).toISOString(),
    });
    expect(overview.error?.code).toBe("42501");
  });

  it("Kennzahlen zählen Gespräche nach Kanal und erster Rolle", async () => {
    const { data, error } = await staffA.rpc("overview_counts", {
      p_business_id: a.businessId,
      p_since7: new Date(0).toISOString(),
      p_since30: new Date(0).toISOString(),
      p_since_month: new Date(0).toISOString(),
    });
    expect(error).toBeNull();
    const d = data as { conversations_30: number; month_channels: { first: string; n: number }[] };
    expect(d.conversations_30).toBe(1);
    expect(d.month_channels).toEqual([expect.objectContaining({ first: "customer", n: 1 })]);
  });
});

describe("RLS nach Umstellung auf Mengenprüfung", () => {
  it("Team sieht nur den eigenen Betrieb, Admin-Tabellen bleiben Admins vorbehalten", async () => {
    expect((await staffA.from("contacts").select("business_id")).data?.every((c) => c.business_id === a.businessId)).toBe(true);
    expect((await staffA.from("conversations").select("id").eq("business_id", b.businessId)).data).toEqual([]);
    // mcp_tokens: nur Admin
    expect((await staffA.from("mcp_tokens").select("id")).data).toEqual([]);
    const owner = await userDb(a.ownerEmail);
    expect((await owner.from("businesses").select("id")).data?.map((x) => x.id)).toEqual([a.businessId]);
  });
});
