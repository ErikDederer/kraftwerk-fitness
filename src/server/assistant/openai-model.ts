import "server-only";
import OpenAI from "openai";
import type { ChatCompletionMessageParam, ChatCompletionTool } from "openai/resources/chat/completions";
import type { ModelAdapter, ModelMessage } from "@/assistant/types";

/**
 * Serverseitiger OpenAI-Adapter (Chat Completions mit Function Calling).
 * Wird nur erzeugt, wenn die Konfiguration ihn ausdrücklich freigibt (Connected-Modus,
 * bestätigtes Modell, geprüfte Verarbeitungsbedingungen) – siehe src/server/config.ts.
 *
 * Datenminimierung: Es werden nur die letzten Nachrichten dieses Gesprächs, Systemregeln
 * und Werkzeugergebnisse übertragen – keine Telefonnummern, Namen oder andere Kontakte.
 */
export function createOpenAiModel(opts: {
  apiKey: string;
  model: string;
  timeoutMs: number;
  /** nur für Tests */
  fetch?: typeof fetch;
}): ModelAdapter {
  const client = new OpenAI({ apiKey: opts.apiKey, timeout: opts.timeoutMs, maxRetries: 1, fetch: opts.fetch });

  return {
    name: `openai:${opts.model}`,
    isExternal: true,
    async complete({ messages, tools, signal }) {
      const response = await client.chat.completions.create(
        {
          model: opts.model,
          messages: messages.map(toOpenAi),
          tools: tools.map<ChatCompletionTool>((t) => ({
            type: "function",
            function: { name: t.name, description: t.description, parameters: t.parameters },
          })),
          tool_choice: "auto",
          parallel_tool_calls: false,
          temperature: 0.2,
          max_completion_tokens: 400,
          // Kein Training/keine Speicherung über die API-Standardeinstellungen hinaus anfordern
          store: false,
        },
        { signal },
      );
      const choice = response.choices[0];
      const usage = usageOf(response.usage);
      const calls = (choice?.message.tool_calls ?? []).filter((c) => c.type === "function");
      if (calls.length > 0) {
        return {
          type: "tool_calls",
          calls: calls.map((c) => ({ id: c.id, name: c.function.name, arguments: c.function.arguments })),
          usage,
        };
      }
      return { type: "text", text: choice?.message.content ?? "", usage };
    },
    async summarize({ instructions, input, signal }) {
      const response = await client.chat.completions.create(
        {
          model: opts.model,
          messages: [
            { role: "system", content: instructions },
            { role: "user", content: input },
          ],
          temperature: 0.2,
          max_completion_tokens: 500,
          store: false,
        },
        { signal },
      );
      return {
        text: response.choices[0]?.message.content?.trim() ?? "",
        usage: usageOf(response.usage),
      };
    },
  };
}

/** prompt_tokens enthält die aus dem Cache gelesenen Tokens – getrennt ausweisen (eigener Preis). */
function usageOf(u: OpenAI.CompletionUsage | undefined) {
  if (!u) return undefined;
  const cached = u.prompt_tokens_details?.cached_tokens ?? 0;
  return { inputTokens: Math.max(0, u.prompt_tokens - cached), outputTokens: u.completion_tokens, cacheReadTokens: cached };
}

function toOpenAi(m: ModelMessage): ChatCompletionMessageParam {
  switch (m.role) {
    case "system":
      return { role: "system", content: m.content };
    case "user":
      return { role: "user", content: m.content };
    case "assistant":
      return m.toolCalls?.length
        ? {
            role: "assistant",
            content: m.content || null,
            tool_calls: m.toolCalls.map((c) => ({ id: c.id, type: "function", function: { name: c.name, arguments: c.arguments } })),
          }
        : { role: "assistant", content: m.content };
    case "tool":
      return { role: "tool", tool_call_id: m.toolCallId, content: m.content };
  }
}
