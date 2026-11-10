import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import type { ModelAdapter, ModelMessage } from "@/assistant/types";

/**
 * Serverseitiger Anthropic-Adapter (Claude, Messages API mit Werkzeugen).
 * Wird nur erzeugt, wenn die Konfiguration ihn freigibt (Connected-Modus, bestätigtes Modell,
 * geprüfte Verarbeitungsbedingungen) – siehe src/server/config.ts.
 *
 * - Die Werkzeugschleife steuert der gemeinsame Runner (src/assistant/runner.ts); dieser Adapter
 *   übersetzt nur Nachrichten und Antworten.
 * - Assistenz-Inhalte mit Werkzeugaufrufen werden unverändert (`raw`, inkl. Thinking-Blöcken)
 *   zurückgegeben, wie von der API verlangt. Mehrere Werkzeugergebnisse gehen in EINER Nachricht zurück.
 * - Datenminimierung wie beim OpenAI-Adapter: nur Systemregeln, letzte Nachrichten dieses Gesprächs,
 *   Werkzeugergebnisse.
 */
export function createAnthropicModel(opts: {
  apiKey: string;
  model: string;
  timeoutMs: number;
  /** nur für Tests */
  fetch?: typeof fetch;
}): ModelAdapter {
  const client = new Anthropic({ apiKey: opts.apiKey, timeout: opts.timeoutMs, maxRetries: 1, fetch: opts.fetch });

  return {
    name: `anthropic:${opts.model}`,
    isExternal: true,
    async complete({ messages, tools, signal }) {
      const { system, turns } = toAnthropic(messages);
      const response = await client.messages.create(
        {
          model: opts.model,
          max_tokens: 2000,
          system,
          messages: turns,
          tools: tools.map<Anthropic.Tool>((t) => ({
            name: t.name,
            description: t.description,
            input_schema: t.parameters as Anthropic.Tool.InputSchema,
          })),
          tool_choice: { type: "auto", disable_parallel_tool_use: true },
          // Kurze Chat-Antworten: geringer Aufwand genügt
          output_config: { effort: "low" },
        },
        { signal },
      );
      const usage = { inputTokens: response.usage.input_tokens, outputTokens: response.usage.output_tokens };

      // Ablehnung oder abgeschnittene Antwort → leerer Text; die Engine übergibt dann an das Team
      if (response.stop_reason === "refusal" || response.stop_reason === "max_tokens") {
        return { type: "text", text: "", usage };
      }
      const calls = response.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
      if (calls.length > 0) {
        return {
          type: "tool_calls",
          calls: calls.map((c) => ({ id: c.id, name: c.name, arguments: JSON.stringify(c.input ?? {}) })),
          usage,
          raw: response.content,
        };
      }
      const text = response.content
        .filter((b): b is Anthropic.TextBlock => b.type === "text")
        .map((b) => b.text)
        .join("\n")
        .trim();
      return { type: "text", text, usage };
    },
    async summarize({ instructions, input, signal }) {
      const response = await client.messages.create(
        { model: opts.model, max_tokens: 500, system: instructions, messages: [{ role: "user", content: input }], output_config: { effort: "low" } },
        { signal },
      );
      const text = response.content
        .filter((b): b is Anthropic.TextBlock => b.type === "text")
        .map((b) => b.text)
        .join("\n")
        .trim();
      return { text: response.stop_reason === "refusal" ? "" : text, usage: { inputTokens: response.usage.input_tokens, outputTokens: response.usage.output_tokens } };
    },
  };
}

/** Übersetzt den neutralen Verlauf: Systemnachrichten → `system`, Werkzeugergebnisse gebündelt. */
export function toAnthropic(messages: ModelMessage[]): { system: string; turns: Anthropic.MessageParam[] } {
  const system = messages
    .filter((m): m is Extract<ModelMessage, { role: "system" }> => m.role === "system")
    .map((m) => m.content)
    .join("\n\n");
  const turns: Anthropic.MessageParam[] = [];
  let pendingResults: Anthropic.ToolResultBlockParam[] = [];
  const flush = () => {
    if (pendingResults.length) {
      turns.push({ role: "user", content: pendingResults });
      pendingResults = [];
    }
  };
  for (const m of messages) {
    switch (m.role) {
      case "system":
        break;
      case "tool":
        pendingResults.push({ type: "tool_result", tool_use_id: m.toolCallId, content: m.content });
        break;
      case "user":
        flush();
        turns.push({ role: "user", content: m.content });
        break;
      case "assistant":
        flush();
        if (m.raw && Array.isArray(m.raw)) {
          turns.push({ role: "assistant", content: m.raw as Anthropic.ContentBlockParam[] });
        } else if (m.toolCalls?.length) {
          turns.push({
            role: "assistant",
            content: m.toolCalls.map<Anthropic.ToolUseBlockParam>((c) => ({
              type: "tool_use",
              id: c.id,
              name: c.name,
              input: safeJson(c.arguments),
            })),
          });
        } else if (m.content) {
          turns.push({ role: "assistant", content: m.content });
        }
        break;
    }
  }
  flush();
  // Die API verlangt, dass das Gespräch mit einer Nutzernachricht beginnt
  while (turns.length && turns[0].role !== "user") turns.shift();
  return { system, turns };
}

function safeJson(raw: string): Record<string, unknown> {
  try {
    const v = JSON.parse(raw || "{}");
    return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
