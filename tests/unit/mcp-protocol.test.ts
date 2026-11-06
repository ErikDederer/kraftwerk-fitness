import { describe, expect, it } from "vitest";
import { handleMcpMessage } from "@/server/mcp/protocol";
import type { BusinessToolContext } from "@/tools/business";

const ctx = (scopes: ("read" | "write")[] = ["read"]): BusinessToolContext => ({
  db: {} as never,
  config: {} as never,
  businessId: "00000000-0000-4000-8000-000000000001",
  scopes,
  clientFactory: () => null,
  now: new Date(),
  actor: "test",
});

describe("MCP-Protokoll", () => {
  it("initialize handelt die Protokollversion aus", async () => {
    const r = (await handleMcpMessage(ctx(), { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } })) as { result: { protocolVersion: string; capabilities: unknown } };
    expect(r.result.protocolVersion).toBe("2025-06-18");
    expect(r.result.capabilities).toEqual({ tools: { listChanged: false } });
    const unknown = (await handleMcpMessage(ctx(), { jsonrpc: "2.0", id: 2, method: "initialize", params: { protocolVersion: "1999-01-01" } })) as { result: { protocolVersion: string } };
    expect(unknown.result.protocolVersion).toBe("2025-11-25");
  });

  it("Benachrichtigungen erhalten keine Antwort; Unsinn → Invalid Request", async () => {
    expect(await handleMcpMessage(ctx(), { jsonrpc: "2.0", method: "notifications/initialized" })).toBeNull();
    expect(await handleMcpMessage(ctx(), { foo: 1 })).toMatchObject({ error: { code: -32600 } });
    expect(await handleMcpMessage(ctx(), { jsonrpc: "2.0", id: 3, method: "resources/list" })).toMatchObject({ error: { code: -32601 } });
  });

  it("tools/list: nur lesende Werkzeuge ohne write-Scope; strikte Schemas", async () => {
    const read = (await handleMcpMessage(ctx(), { jsonrpc: "2.0", id: 4, method: "tools/list" })) as { result: { tools: { name: string; inputSchema: { additionalProperties?: boolean } }[] } };
    const names = read.result.tools.map((t) => t.name);
    expect(names).toContain("knowledge_get");
    expect(names).toContain("crm_find_contacts");
    expect(names).not.toContain("chatwoot_reply");
    for (const t of read.result.tools) expect(t.inputSchema.additionalProperties).toBe(false);
    const write = (await handleMcpMessage(ctx(["read", "write"]), { jsonrpc: "2.0", id: 5, method: "tools/list" })) as { result: { tools: { name: string }[] } };
    expect(write.result.tools.map((t) => t.name)).toEqual(expect.arrayContaining(["chatwoot_reply", "chatwoot_label", "chatwoot_handoff", "crm_book_appointment", "consent_record_opt_out"]));
  });

  it("tools/call: Scope, unbekannte Werkzeuge, zusätzliche Felder", async () => {
    const denied = (await handleMcpMessage(ctx(), { jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "chatwoot_reply", arguments: {} } })) as { result: { isError: boolean; structuredContent: { error: string } } };
    expect(denied.result.isError).toBe(true);
    expect(denied.result.structuredContent.error).toContain("write");
    expect(await handleMcpMessage(ctx(), { jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "nope" } })).toMatchObject({ error: { code: -32602 } });
    const extra = (await handleMcpMessage(ctx(), { jsonrpc: "2.0", id: 8, method: "tools/call", params: { name: "crm_find_contacts", arguments: { query: "a", business_id: "x" } } })) as { result: { isError: boolean } };
    expect(extra.result.isError).toBe(true);
  });
});
