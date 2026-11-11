import { describe, expect, it } from "vitest";
import { createAnthropicModel, toAnthropic } from "@/server/assistant/anthropic-model";
import type { ModelMessage } from "@/assistant/types";

const ctx = { today: "2026-11-04" as never, nowLabel: "", state: {}, availableTools: [], resourceNames: [] };
const tools = [{ name: "get_info", description: "Info", parameters: { type: "object", properties: { topic: { type: "string" } }, required: ["topic"], additionalProperties: false } }];

function fakeFetch(body: unknown, seen: unknown[] = []) {
  return (async (_url: string, init: RequestInit) => {
    seen.push(JSON.parse(String(init.body)));
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  }) as unknown as typeof fetch;
}

const message = (content: unknown[], stop_reason: string) => ({
  id: "msg_1",
  type: "message",
  role: "assistant",
  model: "claude-haiku-5-5",
  content,
  stop_reason,
  stop_sequence: null,
  usage: { input_tokens: 120, output_tokens: 30 },
});

describe("Anthropic-Adapter", () => {
  it("übersetzt Verlauf: System gebündelt, Werkzeugergebnisse in einer Nachricht, Rohinhalte unverändert", () => {
    const raw = [{ type: "thinking", thinking: "", signature: "sig" }, { type: "tool_use", id: "t1", name: "x", input: {} }];
    const msgs: ModelMessage[] = [
      { role: "system", content: "A" },
      { role: "system", content: "B" },
      { role: "assistant", content: "Altlast ohne Nutzer davor" },
      { role: "user", content: "Hallo" },
      { role: "assistant", content: "", toolCalls: [{ id: "t1", name: "x", arguments: "{}" }], raw },
      { role: "tool", toolCallId: "t1", name: "x", content: '{"ok":1}' },
      { role: "tool", toolCallId: "t2", name: "y", content: '{"ok":2}' },
    ];
    const { system, turns } = toAnthropic(msgs);
    expect(system).toEqual([
      { type: "text", text: "A", cache_control: { type: "ephemeral" } },
      { type: "text", text: "B" },
    ]);
    expect(turns[0]).toEqual({ role: "user", content: "Hallo" });
    expect(turns[1]).toEqual({ role: "assistant", content: raw });
    expect(turns[2]).toEqual({
      role: "user",
      content: [
        { type: "tool_result", tool_use_id: "t1", content: '{"ok":1}' },
        { type: "tool_result", tool_use_id: "t2", content: '{"ok":2}' },
      ],
    });
  });

  it("Werkzeugaufruf mit Nutzung und Rohinhalt; Anfrage ohne erzwungenes Werkzeug und ohne Sampling-Parameter", async () => {
    const seen: Record<string, unknown>[] = [];
    const content = [{ type: "tool_use", id: "toolu_1", name: "get_info", input: { topic: "pricing" } }];
    const model = createAnthropicModel({ apiKey: "test", model: "claude-haiku-5-5", timeoutMs: 5000, fetch: fakeFetch(message(content, "tool_use"), seen) });
    const r = await model.complete({ messages: [{ role: "system", content: "S" }, { role: "user", content: "Preise?" }], tools, context: ctx, signal: new AbortController().signal });
    expect(r).toEqual({
      type: "tool_calls",
      calls: [{ id: "toolu_1", name: "get_info", arguments: '{"topic":"pricing"}' }],
      usage: { inputTokens: 120, outputTokens: 30, cacheReadTokens: 0, cacheWriteTokens: 0 },
      raw: content,
    });
    expect(seen[0]).toMatchObject({
      model: "claude-haiku-5-5",
      system: [{ type: "text", text: "S", cache_control: { type: "ephemeral" } }],
      tool_choice: { type: "auto" },
    });
    expect(seen[0]).not.toHaveProperty("temperature");
    expect((seen[0].tools as { input_schema: unknown }[])[0].input_schema).toEqual(tools[0].parameters);
  });

  it("Textantwort; Ablehnung → leerer Text (Engine übergibt an das Team)", async () => {
    const ok = createAnthropicModel({ apiKey: "t", model: "claude-haiku-5-5", timeoutMs: 5000, fetch: fakeFetch(message([{ type: "text", text: "Hallo!" }], "end_turn")) });
    expect(await ok.complete({ messages: [{ role: "user", content: "Hi" }], tools, context: ctx, signal: new AbortController().signal })).toMatchObject({ type: "text", text: "Hallo!" });
    const refusal = createAnthropicModel({ apiKey: "t", model: "claude-haiku-5-5", timeoutMs: 5000, fetch: fakeFetch(message([], "refusal")) });
    expect(await refusal.complete({ messages: [{ role: "user", content: "Hi" }], tools, context: ctx, signal: new AbortController().signal })).toMatchObject({ type: "text", text: "" });
  });
});
