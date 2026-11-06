import { describe, expect, it } from "vitest";
import { createOpenAiModel } from "@/server/assistant/openai-model";
import { toolSpecsForModel } from "@/tools/schemas";

function fakeFetch(responseBody: unknown, capture: { body?: Record<string, unknown> }) {
  return (async (_url: RequestInfo | URL, init?: RequestInit) => {
    capture.body = JSON.parse(String(init?.body));
    return new Response(JSON.stringify(responseBody), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
}

const ctx = { today: "2026-10-13", nowLabel: "", state: {}, availableTools: [], trainerNames: [] };

describe("OpenAI-Adapter", () => {
  it("übersetzt Werkzeugaufrufe und sendet nur Gesprächsinhalt und Werkzeugdefinitionen", async () => {
    const capture: { body?: Record<string, unknown> } = {};
    const model = createOpenAiModel({
      apiKey: "sk-test-xxxxxxxxxxxxxxxxxxxxxxxx",
      model: "gpt-4o-mini",
      timeoutMs: 5000,
      fetch: fakeFetch(
        {
          id: "x",
          object: "chat.completion",
          created: 0,
          model: "gpt-4o-mini",
          choices: [
            {
              index: 0,
              finish_reason: "tool_calls",
              message: { role: "assistant", content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "get_business_information", arguments: '{"topic":"pricing"}' } }] },
            },
          ],
          usage: { prompt_tokens: 100, completion_tokens: 10, total_tokens: 110 },
        },
        capture,
      ),
    });
    const r = await model.complete({
      messages: [
        { role: "system", content: "Regeln" },
        { role: "user", content: "Was kostet das?" },
      ],
      tools: toolSpecsForModel(["get_business_information"]),
      context: ctx,
      signal: new AbortController().signal,
    });
    expect(r).toEqual({
      type: "tool_calls",
      calls: [{ id: "c1", name: "get_business_information", arguments: '{"topic":"pricing"}' }],
      usage: { inputTokens: 100, outputTokens: 10 },
    });
    expect(capture.body?.model).toBe("gpt-4o-mini");
    expect(capture.body?.parallel_tool_calls).toBe(false);
    const sent = JSON.stringify(capture.body);
    expect(sent).not.toMatch(/\+49|business_id|contact_id/);
    const params = (capture.body?.tools as { function: { parameters: { additionalProperties: boolean } } }[])[0].function.parameters;
    expect(params.additionalProperties).toBe(false);
  });

  it("liefert Text-Antworten", async () => {
    const capture = {};
    const model = createOpenAiModel({
      apiKey: "sk-test-xxxxxxxxxxxxxxxxxxxxxxxx",
      model: "gpt-4.1-mini",
      timeoutMs: 5000,
      fetch: fakeFetch(
        { id: "y", object: "chat.completion", created: 0, model: "gpt-4.1-mini", choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: "Hallo!" } }] },
        capture,
      ),
    });
    const r = await model.complete({ messages: [{ role: "user", content: "Hi" }], tools: [], context: ctx, signal: new AbortController().signal });
    expect(r).toMatchObject({ type: "text", text: "Hallo!" });
  });
});
