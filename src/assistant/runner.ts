import { parseToolArgs, toolSpecsForModel, type ToolName } from "@/tools/schemas";
import type { Awaiting, LeadDraft, ModelAdapter, ModelContext, ModelMessage, ModelUsage, ServiceCode } from "./types";

/** Ergebnis eines Werkzeugaufrufs (serverseitig ausgeführt). */
export type ToolOutcome = {
  /** An das Modell zurückgegebene Daten (nur das Nötigste) */
  result: Record<string, unknown>;
  /** Beendet den Lauf (z. B. Übergabe an das Team) – der Server hat bereits geantwortet. */
  terminal?: boolean;
};

export type ToolExecutor = (name: ToolName, args: unknown) => Promise<ToolOutcome>;

export type RunLimits = {
  maxToolCalls: number;
  timeoutMs: number;
};

export type RunResult =
  | {
      kind: "reply";
      text: string;
      awaiting?: Awaiting;
      bookingService?: ServiceCode;
      bookingParty?: number;
      lead?: LeadDraft | null;
      dropBookingIntent?: boolean;
      toolCalls: string[];
      usage: ModelUsage;
    }
  | { kind: "terminal"; toolCalls: string[]; usage: ModelUsage }
  | { kind: "inactive"; toolCalls: string[]; usage: ModelUsage }
  | { kind: "failed"; reason: "timeout" | "tool_limit" | "model_error"; toolCalls: string[]; usage: ModelUsage };

/**
 * Führt die Werkzeugschleife aus. Grenzen:
 * - höchstens `maxToolCalls` Werkzeugaufrufe insgesamt,
 * - Gesamtlaufzeit `timeoutMs` (Abbruch per AbortSignal),
 * - vor jedem Werkzeug wird geprüft, ob die Assistenz noch zuständig ist (`isStillActive`).
 * Werkzeugnamen und Argumente werden strikt validiert; Fehler gehen als Ergebnis an das Modell zurück.
 */
export async function runAssistant(opts: {
  adapter: ModelAdapter;
  messages: ModelMessage[];
  context: ModelContext;
  tools: readonly ToolName[];
  execute: ToolExecutor;
  limits: RunLimits;
  isStillActive: () => Promise<boolean>;
}): Promise<RunResult> {
  const { adapter, context, limits } = opts;
  const messages = [...opts.messages];
  const toolCalls: string[] = [];
  const usage: ModelUsage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
  const specs = toolSpecsForModel(opts.tools);
  const allowed = new Set<string>(opts.tools);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), limits.timeoutMs);
  const timeout = new Promise<"timeout">((resolve) =>
    controller.signal.addEventListener("abort", () => resolve("timeout"), { once: true }),
  );

  try {
    // Eine Runde mehr als Werkzeugaufrufe, damit nach dem letzten Werkzeug noch geantwortet werden kann
    for (let round = 0; round <= limits.maxToolCalls; round++) {
      let response;
      try {
        const r = await Promise.race([
          adapter.complete({ messages, tools: specs, context, signal: controller.signal }),
          timeout,
        ]);
        if (r === "timeout") return { kind: "failed", reason: "timeout", toolCalls, usage };
        response = r;
      } catch {
        if (controller.signal.aborted) return { kind: "failed", reason: "timeout", toolCalls, usage };
        return { kind: "failed", reason: "model_error", toolCalls, usage };
      }
      if (response.usage) {
        usage.inputTokens += response.usage.inputTokens;
        usage.outputTokens += response.usage.outputTokens;
        usage.cacheReadTokens = (usage.cacheReadTokens ?? 0) + (response.usage.cacheReadTokens ?? 0);
        usage.cacheWriteTokens = (usage.cacheWriteTokens ?? 0) + (response.usage.cacheWriteTokens ?? 0);
      }

      if (response.type === "text") {
        return {
          kind: "reply",
          text: response.text,
          awaiting: response.awaiting,
          bookingService: response.bookingService,
          bookingParty: response.bookingParty,
          lead: response.lead,
          dropBookingIntent: response.dropBookingIntent,
          toolCalls,
          usage,
        };
      }

      messages.push({ role: "assistant", content: "", toolCalls: response.calls, raw: response.raw });
      for (const call of response.calls) {
        if (toolCalls.length >= limits.maxToolCalls) {
          return { kind: "failed", reason: "tool_limit", toolCalls, usage };
        }
        toolCalls.push(call.name);

        let content: Record<string, unknown>;
        const parsed = allowed.has(call.name) ? parseToolArgs(call.name, call.arguments) : { ok: false as const, error: "Werkzeug nicht verfügbar" };
        if (!parsed.ok) {
          content = { error: parsed.error };
        } else {
          if (!(await opts.isStillActive())) return { kind: "inactive", toolCalls, usage };
          const outcome = await opts.execute(parsed.name, parsed.args);
          if (outcome.terminal) return { kind: "terminal", toolCalls, usage };
          content = outcome.result;
        }
        messages.push({ role: "tool", toolCallId: call.id, name: call.name, content: JSON.stringify(content) });
      }
    }
    return { kind: "failed", reason: "tool_limit", toolCalls, usage };
  } finally {
    clearTimeout(timer);
  }
}
