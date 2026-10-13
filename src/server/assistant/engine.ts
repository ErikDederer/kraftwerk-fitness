import "server-only";
import { createMockModel } from "@/assistant/mock-model";
import { sanitizeAssistantText } from "@/assistant/output-filter";
import { buildContextMessage, buildSystemPrompt } from "@/assistant/prompt";
import { runAssistant } from "@/assistant/runner";
import type { AssistantState, ModelAdapter, ModelContext, ModelMessage } from "@/assistant/types";
import { isOptOut, mentionsHealth } from "@/domain/intents";
import { berlinToUtc, berlinYmd, formatBerlin } from "@/lib/time";
import type { AppConfig } from "@/server/config";
import type { Db } from "@/server/supabase/clients";
import { parseAssistantState } from "./state";
import { availableTools, createToolExecutor, HANDOFF_TEXT, type ToolContext } from "./tool-executors";

export const OPT_OUT_CONFIRMATION =
  "Alles klar – wir senden dir keine weiteren Nachrichten von uns aus. Wenn du uns schreibst, antworten wir natürlich gern.";
export const HEALTH_REPLY =
  "Danke, dass du das teilst. Zu gesundheitlichen Fragen kann ich keine Empfehlung geben – bitte sprich das mit deiner Ärztin oder deinem Arzt ab. Soll ich dich mit unserem Team verbinden?";
export const ASSISTANT_OFF_REPLY = "Danke für deine Nachricht! Unser Team meldet sich hier im Chat bei dir.";
export const FAILURE_REPLY =
  "Entschuldige, ich konnte deine Nachricht gerade nicht verarbeiten. Ich gebe sie an unser Team weiter.";

export type EngineDeps = {
  /** Service-Client – alle Zugriffe werden auf studioId begrenzt */
  db: Db;
  config: AppConfig;
  adapter?: ModelAdapter;
  now?: () => Date;
};

export type InboundMessage = {
  studioId: string;
  conversationId: string;
  text: string;
  provider: "simulator" | "whatsapp";
  externalId: string;
};

export type EngineOutcome =
  | "duplicate"
  | "opt_out_confirmed"
  | "opt_out_recorded"
  | "silent"
  | "assistant_disabled"
  | "health_notice"
  | "followup_consent"
  | "replied"
  | "handed_off"
  | "discarded"
  | "failed";

/** Optionaler Vorverarbeitungsschritt (z. B. Einwilligung in Erinnerung, Aufgabe 5). */
export type PreModelHook = (args: {
  deps: EngineDeps;
  ctx: ToolContext;
  text: string;
  messageId: string;
}) => Promise<EngineOutcome | undefined>;

const preModelHooks: PreModelHook[] = [];
export function addPreModelHook(hook: PreModelHook) {
  preModelHooks.push(hook);
}

export function getModelAdapter(config: AppConfig): ModelAdapter {
  if (config.assistant.provider === "openai") {
    throw new Error("OpenAI-Adapter ist noch nicht freigeschaltet");
  }
  return createMockModel();
}

async function loadContext(db: Db, studioId: string, conversationId: string) {
  const { data: conv, error } = await db
    .from("conversations")
    .select("id, studio_id, contact_id, status, ai_epoch, assistant_state, studios(name, assistant_enabled)")
    .eq("id", conversationId)
    .eq("studio_id", studioId)
    .single();
  if (error || !conv) throw new Error("Gespräch nicht gefunden");
  const { count } = await db
    .from("messages")
    .select("id", { count: "exact", head: true })
    .eq("studio_id", studioId)
    .eq("conversation_id", conversationId)
    .eq("role", "assistant");
  return { conv, hasAssistantMessage: (count ?? 0) > 0 };
}

async function buildHistory(db: Db, studioId: string, conversationId: string, limit: number): Promise<ModelMessage[]> {
  const { data } = await db
    .from("messages")
    .select("role, body")
    .eq("studio_id", studioId)
    .eq("conversation_id", conversationId)
    .in("role", ["customer", "assistant", "staff"])
    .order("created_at", { ascending: false })
    .limit(limit);
  return (data ?? []).reverse().map((m) =>
    m.role === "customer"
      ? { role: "user" as const, content: m.body.slice(0, 1000) }
      : { role: "assistant" as const, content: (m.role === "staff" ? `[Team] ${m.body}` : m.body).slice(0, 1000) },
  );
}

/**
 * Verarbeitet eine eingehende Kundennachricht (Simulator oder künftiger WhatsApp-Webhook).
 * Reihenfolge: Deduplizierung → Abmeldung (deterministisch) → Zuständigkeit → Vorverarbeitung
 * → Modell mit Werkzeugen → gesicherte Antwort (nur wenn die KI weiterhin zuständig ist).
 */
export async function handleCustomerMessage(deps: EngineDeps, input: InboundMessage): Promise<EngineOutcome> {
  const { db, config } = deps;
  const now = deps.now?.() ?? new Date();
  const text = input.text.trim().slice(0, 2000);
  if (!text) return "silent";

  const { data: recorded, error: recErr } = await db.rpc("channel_record_customer_message", {
    p_studio_id: input.studioId,
    p_conversation_id: input.conversationId,
    p_body: text,
    p_provider: input.provider,
    p_external_id: input.externalId,
  });
  if (recErr || !recorded?.[0]) throw new Error("Nachricht konnte nicht gespeichert werden");
  const rec = recorded[0];
  if (rec.duplicate) return "duplicate";
  const messageId = rec.message_id!;

  const { conv, hasAssistantMessage } = await loadContext(db, input.studioId, input.conversationId);
  const studioName = conv.studios?.name ?? "deinem Studio";
  let disclosed = hasAssistantMessage;
  const withDisclosure = (body: string) => {
    if (disclosed) return body;
    disclosed = true;
    return `Hallo, ich bin Mia, die digitale Assistentin (KI) von ${studioName}. ${body}`;
  };
  const appendAssistant = async (body: string, meta: Record<string, unknown> = {}) => {
    const { data } = await db.rpc("assistant_append_message", {
      p_studio_id: input.studioId,
      p_conversation_id: input.conversationId,
      p_expected_epoch: conv.ai_epoch,
      p_body: withDisclosure(body),
      p_meta: meta as never,
    });
    return Boolean(data);
  };

  // 1. Abmeldung – unabhängig vom Modell und vom Gesprächsstatus
  if (isOptOut(text)) {
    const { data: isNew } = await db.rpc("channel_record_opt_out", {
      p_studio_id: input.studioId,
      p_contact_id: conv.contact_id,
      p_conversation_id: input.conversationId,
      p_message_id: messageId,
    });
    if (isNew && conv.status === "ai_active") {
      await appendAssistant(OPT_OUT_CONFIRMATION, { kind: "opt_out_confirmation" });
      return "opt_out_confirmed";
    }
    return "opt_out_recorded";
  }

  // 2. Nur antworten, wenn die KI zuständig ist
  if (conv.status !== "ai_active") return "silent";

  if (!conv.studios?.assistant_enabled) {
    await db.rpc("assistant_handoff", {
      p_studio_id: input.studioId,
      p_conversation_id: input.conversationId,
      p_expected_epoch: conv.ai_epoch,
      p_reason: "Assistenz ist deaktiviert",
      p_customer_text: ASSISTANT_OFF_REPLY,
    });
    return "assistant_disabled";
  }

  const ctx: ToolContext = {
    db,
    config,
    studioId: input.studioId,
    conversationId: input.conversationId,
    contactId: conv.contact_id,
    epoch: conv.ai_epoch,
    now,
    customerText: text,
    state: parseAssistantState(conv.assistant_state),
    withDisclosure,
    appendAssistant,
  };
  const saveState = (state: AssistantState) =>
    db.rpc("assistant_set_state", {
      p_studio_id: input.studioId,
      p_conversation_id: input.conversationId,
      p_expected_epoch: conv.ai_epoch,
      p_state: state as never,
    });

  // 3. Deterministische Vorverarbeitung
  for (const hook of preModelHooks) {
    const outcome = await hook({ deps, ctx, text, messageId });
    if (outcome) return outcome;
  }

  // 4. Mögliche Gesundheitsangaben: nicht an das Modell senden, keine Empfehlung
  if (mentionsHealth(text)) {
    await db
      .from("messages")
      .update({ meta: { possible_health_data: true } })
      .eq("id", messageId)
      .eq("studio_id", input.studioId);
    if (await appendAssistant(HEALTH_REPLY, { kind: "health_notice" })) {
      await saveState({ awaiting: "handoff_offer" });
    }
    return "health_notice";
  }

  // 5. Modell mit Werkzeugen
  const adapter = deps.adapter ?? getModelAdapter(config);
  if (adapter.isExternal) {
    const since = berlinToUtc(berlinYmd(now), "00:00").toISOString();
    const { count } = await db
      .from("usage_events")
      .select("id", { count: "exact", head: true })
      .eq("studio_id", input.studioId)
      .eq("kind", "model_call")
      .gte("created_at", since);
    if ((count ?? 0) >= config.assistant.dailyModelCallLimit) {
      await db.rpc("assistant_handoff", {
        p_studio_id: input.studioId,
        p_conversation_id: input.conversationId,
        p_expected_epoch: conv.ai_epoch,
        p_reason: "Tageslimit der Assistenz erreicht",
        p_customer_text: withDisclosure(HANDOFF_TEXT),
      });
      return "handed_off";
    }
  }

  const { data: trainers } = await db.from("trainers").select("name").eq("studio_id", input.studioId).eq("active", true);
  const tools = availableTools();
  const modelContext: ModelContext = {
    today: berlinYmd(now),
    nowLabel: formatBerlin(now, "EEEE, d. MMMM yyyy, HH:mm"),
    state: ctx.state,
    availableTools: tools,
    trainerNames: (trainers ?? []).map((t) => t.name),
  };
  const history = await buildHistory(db, input.studioId, input.conversationId, config.assistant.maxHistoryMessages);
  const messages: ModelMessage[] = [
    { role: "system", content: buildSystemPrompt(studioName) },
    { role: "system", content: buildContextMessage(modelContext) },
    ...history,
  ];

  const isStillActive = async () => {
    const { data } = await db
      .from("conversations")
      .select("status, ai_epoch")
      .eq("id", input.conversationId)
      .eq("studio_id", input.studioId)
      .single();
    return data?.status === "ai_active" && data.ai_epoch === conv.ai_epoch;
  };

  const result = await runAssistant({
    adapter,
    messages,
    context: modelContext,
    tools,
    execute: createToolExecutor(ctx),
    limits: { maxToolCalls: config.assistant.maxToolCalls, timeoutMs: config.assistant.timeoutMs },
    isStillActive,
  });

  if (adapter.isExternal) {
    await db.from("usage_events").insert({
      studio_id: input.studioId,
      kind: "model_call",
      units: result.usage.inputTokens + result.usage.outputTokens,
    });
  }

  const audit = (action: string, details: Record<string, unknown> = {}) =>
    db.from("audit_events").insert({
      studio_id: input.studioId,
      actor_type: "assistant",
      action,
      entity_type: "conversation",
      entity_id: input.conversationId,
      details: details as never,
    });

  switch (result.kind) {
    case "terminal":
      return "handed_off";
    case "inactive":
      await audit("assistant.reply_discarded", { reason: "conversation_changed" });
      return "discarded";
    case "failed": {
      await audit("assistant.failed", { reason: result.reason });
      const handed = await db.rpc("assistant_handoff", {
        p_studio_id: input.studioId,
        p_conversation_id: input.conversationId,
        p_expected_epoch: conv.ai_epoch,
        p_reason: `Technischer Fehler der Assistenz (${result.reason})`,
        p_customer_text: withDisclosure(FAILURE_REPLY),
      });
      return handed.data ? "handed_off" : "discarded";
    }
    case "reply": {
      const text = sanitizeAssistantText(result.text, [new URL(config.baseUrl).origin]);
      const sent = await appendAssistant(text, result.awaiting ? { awaiting: result.awaiting } : {});
      if (!sent) {
        await audit("assistant.reply_discarded", { reason: "conversation_changed" });
        return "discarded";
      }
      const next: AssistantState = { ...ctx.state, awaiting: result.awaiting };
      if (result.bookingService) next.bookingService = result.bookingService;
      if (!result.awaiting) delete next.awaiting;
      if (result.awaiting !== "booking_confirmation") delete next.pendingSlotId;
      await saveState(next);
      return "replied";
    }
  }
}
