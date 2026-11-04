import { randomInt } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createChatwootMockClient, type MockCall } from "@/server/chatwoot/client";
import { newToken, sha256Hex } from "@/server/crypto/secretbox";
import { authenticateMcp, MCP_TOKEN_PREFIX } from "@/server/mcp/auth";
import { handleMcpMessage } from "@/server/mcp/protocol";
import { callStudioTool, type StudioToolContext } from "@/tools/studio";
import { cleanupFixtures, createStudioFixture, serviceDb, userDb, type StudioFixture } from "../support/db";
import { messagesOf, testConfig } from "../support/engine";

let a: StudioFixture;
let b: StudioFixture;
let calls: MockCall[] = [];
let cwConversationId: string;

function ctx(studioId: string, scopes: ("read" | "write")[] = ["read", "write"], config = testConfig()): StudioToolContext {
  return { db: serviceDb() as never, config, studioId, scopes, clientFactory: () => createChatwootMockClient(calls), now: new Date(), actor: "test" };
}

async function mcpToken(studioId: string, scopes: string[] = ["read"]) {
  const t = `${MCP_TOKEN_PREFIX}${newToken().token}`;
  const { data } = await serviceDb()
    .from("mcp_tokens")
    .insert({ studio_id: studioId, name: "Test", token_hash: sha256Hex(t), scopes })
    .select("id")
    .single()
    .throwOnError();
  return { token: t, id: data!.id };
}

beforeAll(async () => {
  a = await createStudioFixture("mcp-a");
  b = await createStudioFixture("mcp-b");
  const db = serviceDb();
  await db.from("trainer_availability").insert([1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ studio_id: a.studioId, trainer_id: a.trainerId, weekday, start_time: "08:00", end_time: "20:00" }))).throwOnError();
  await db.from("chatwoot_links").insert({ studio_id: a.studioId, account_id: 300_000 + randomInt(1, 600_000), webhook_token_hash: newToken().hash, handoff_team_id: 2 }).throwOnError();
  const { data } = await db
    .from("conversations")
    .insert({ studio_id: a.studioId, contact_id: a.contactId, chatwoot_conversation_id: 9_000 + randomInt(1, 900_000) })
    .select("id")
    .single()
    .throwOnError();
  cwConversationId = data!.id;
});
afterAll(cleanupFixtures);

describe("MCP-Authentifizierung", () => {
  it("gültiges Token → Studio und Scopes; widerrufen oder falsch → null", async () => {
    const { token, id } = await mcpToken(a.studioId, ["read", "write"]);
    const p = await authenticateMcp(serviceDb() as never, `Bearer ${token}`);
    expect(p).toMatchObject({ studioId: a.studioId, scopes: ["read", "write"] });
    expect(await authenticateMcp(serviceDb() as never, `Bearer ${token}x`)).toBeNull();
    expect(await authenticateMcp(serviceDb() as never, token)).toBeNull();
    await serviceDb().from("mcp_tokens").update({ revoked_at: new Date().toISOString() }).eq("id", id).throwOnError();
    expect(await authenticateMcp(serviceDb() as never, `Bearer ${token}`)).toBeNull();
  });
});

describe("Studio-Werkzeuge", () => {
  it("knowledge_get liefert nur das eigene Wissen", async () => {
    const r = await callStudioTool(ctx(a.studioId), "knowledge_get", {});
    expect(r.ok).toBe(true);
    const items = (r as unknown as { data: { items: { content: string }[] } }).data.items;
    expect(items.map((i) => i.content)).toEqual(["Test 10 €"]);
  });

  it("crm_find_contacts (intern) maskiert Telefonnummern und sieht kein fremdes Studio", async () => {
    await serviceDb().from("contacts").update({ phone: "+493023125777" }).eq("id", a.contactId).throwOnError();
    const r = await callStudioTool(ctx(a.studioId), "crm_find_contacts", { query: "Kontakt" });
    const contacts = (r as unknown as { data: { contacts: { id: string; phoneMasked: string }[] } }).data.contacts;
    expect(contacts.map((c) => c.id)).toEqual([a.contactId]);
    expect(contacts[0].phoneMasked).toBe("+493•••777");
    const foreign = await callStudioTool(ctx(a.studioId), "crm_get_contact", { contact_id: b.contactId });
    expect(foreign).toEqual({ ok: false, error: "Kontakt nicht gefunden" });
  });

  it("crm_available_slots + crm_book_appointment (idempotent)", async () => {
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    const slots = await callStudioTool(ctx(a.studioId), "crm_available_slots", { service: "probetraining", date_from: tomorrow, date_to: tomorrow });
    const first = (slots as unknown as { data: { slots: { starts_at: string; trainer_id: string }[] } }).data.slots[0];
    expect(first).toBeDefined();
    const args = { contact_id: a.contactId, service: "probetraining", trainer_id: first.trainer_id, starts_at: first.starts_at, idempotency_key: "mcp-test-123" };
    expect(await callStudioTool(ctx(a.studioId), "crm_book_appointment", args)).toMatchObject({ ok: true, data: { status: "booked" } });
    expect(await callStudioTool(ctx(a.studioId), "crm_book_appointment", args)).toMatchObject({ ok: true, data: { status: "already_booked" } });
    expect(await callStudioTool(ctx(a.studioId, ["read"]), "crm_book_appointment", args)).toMatchObject({ ok: false });
  });

  it("Magicline-Stub: im Demo-Modus fiktive Daten, im Connected-Modus klare Fehlermeldung", async () => {
    await serviceDb().from("studios").update({ crm_provider: "magicline" }).eq("id", b.studioId).throwOnError();
    const demo = await callStudioTool(ctx(b.studioId), "crm_find_contacts", { query: "" });
    expect(demo).toMatchObject({ ok: true, data: { provider: "magicline", simulated: true } });
    const live = await callStudioTool(ctx(b.studioId, ["read"], { ...testConfig(), mode: "connected", isDemo: false }), "crm_find_contacts", { query: "" });
    expect(live).toEqual({ ok: false, error: "CRM „magicline“ ist nicht konfiguriert" });
  });

  it("chatwoot_reply: Antwort wird über die Inbox zugestellt; fremdes Gespräch nicht erreichbar", async () => {
    calls = [];
    const r = await callStudioTool(ctx(a.studioId), "chatwoot_reply", { conversation_id: cwConversationId, text: "Hallo aus dem Agenten" });
    expect(r).toMatchObject({ ok: true, data: { delivery_status: "sent" } });
    expect(calls.map((c) => c.method)).toEqual(["sendMessage"]);
    expect(await callStudioTool(ctx(b.studioId), "chatwoot_reply", { conversation_id: cwConversationId, text: "x" })).toEqual({ ok: false, error: "Gespräch nicht gefunden" });
  });

  it("chatwoot_handoff übergibt an das Team und führt die Chatwoot-Aktionen aus", async () => {
    calls = [];
    const r = await callStudioTool(ctx(a.studioId), "chatwoot_handoff", { conversation_id: cwConversationId, reason: "Vertragsfrage" });
    expect(r).toMatchObject({ ok: true, data: { status: "handed_off" } });
    expect(calls.map((c) => c.method)).toEqual(["sendMessage", "addLabels", "assignTeam", "toggleStatus"]);
    const again = await callStudioTool(ctx(a.studioId), "chatwoot_handoff", { conversation_id: cwConversationId, reason: "Vertragsfrage" });
    expect(again).toMatchObject({ ok: true, data: { status: "not_needed" } });
  });

  it("consent_record_opt_out + consent_status", async () => {
    expect(await callStudioTool(ctx(a.studioId), "consent_record_opt_out", { conversation_id: cwConversationId })).toMatchObject({ ok: true, data: { status: "recorded" } });
    const s = await callStudioTool(ctx(a.studioId), "consent_status", { contact_id: a.contactId });
    expect(s).toMatchObject({ ok: true, data: { may_send_marketing: false, marketing: { status: "revoked" } } });
    const audit = await serviceDb().from("audit_events").select("action, details").eq("studio_id", a.studioId).like("action", "mcp.%");
    expect(audit.data?.map((e) => e.action)).toEqual(expect.arrayContaining(["mcp.reply", "mcp.handoff", "mcp.opt_out"]));
    expect(JSON.stringify(audit.data)).not.toContain("Hallo aus dem Agenten");
  });

  it("budget_status zählt nur das eigene Studio", async () => {
    const r = await callStudioTool(ctx(a.studioId), "budget_status", {});
    expect(r.ok).toBe(true);
    expect((r as unknown as { data: { messages_outbound: number } }).data.messages_outbound).toBeGreaterThanOrEqual(1);
  });

  it("über das Protokoll: tools/call liefert strukturierte Inhalte", async () => {
    const res = (await handleMcpMessage(ctx(a.studioId, ["read"]), {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "knowledge_get", arguments: { topic: "pricing" } },
    })) as { result: { isError: boolean; structuredContent: { items: unknown[] } } };
    expect(res.result.isError).toBe(false);
    expect(res.result.structuredContent.items).toHaveLength(1);
  });
});

describe("RLS: mcp_tokens", () => {
  it("Team sieht keine Zugänge; Inhaber·in sieht Metadaten, aber keinen Hash; Anlegen nur serverseitig", async () => {
    await mcpToken(a.studioId);
    const staff = await userDb(a.staffEmail);
    expect((await staff.from("mcp_tokens").select("id")).data ?? []).toHaveLength(0);
    const owner = await userDb(a.ownerEmail);
    const { data } = await owner.from("mcp_tokens").select("name, scopes");
    expect((data ?? []).length).toBeGreaterThanOrEqual(1);
    expect((await owner.from("mcp_tokens").select("token_hash")).error).not.toBeNull();
    const ins = await owner.from("mcp_tokens").insert({ studio_id: a.studioId, name: "x", token_hash: "0".repeat(64) });
    expect(ins.error).not.toBeNull();
    const ownerB = await userDb(b.ownerEmail);
    const { data: other } = await ownerB.from("mcp_tokens").select("id").eq("studio_id", a.studioId);
    expect(other ?? []).toHaveLength(0);
  });

  it("Engine-Gespräche bleiben unberührt", async () => {
    expect((await messagesOf(a.conversationId)).length).toBeGreaterThanOrEqual(1);
  });
});
