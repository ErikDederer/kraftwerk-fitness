import "server-only";
import { createMockModel } from "@/assistant/mock-model";
import { sanitizeAssistantText } from "@/assistant/output-filter";
import { buildContextMessage, buildSystemPrompt, type PromptBranch } from "@/assistant/prompt";
import { questionnaireFor } from "@/domain/branches";
import { getBranchPackage } from "@/server/branches";
import { runAssistant } from "@/assistant/runner";
import type { AssistantState, ModelAdapter, ModelContext, ModelMessage, ModelUsage } from "@/assistant/types";
import { isAffirmative, isNegative, isOptOut, mentionsHealth } from "@/domain/intents";
import { cleanLeadFields, usableContactName } from "@/domain/leads";
import { cleanSummary, extractiveSummary, HEALTH_PLACEHOLDER, SUMMARY_INSTRUCTIONS, SUMMARY_MAX_BATCH, SUMMARY_MIN_BATCH, summaryPrompt } from "@/domain/summary";
import { isDayRental } from "@/domain/stays";
import { berlinToUtc, berlinYmd, formatBerlin } from "@/lib/time";
import type { AppConfig } from "@/server/config";
import type { Db } from "@/server/supabase/clients";
import { handoffWithOpening, openingStatus } from "@/domain/opening";
import { loadOpeningSetup } from "@/server/opening";
import { log } from "@/server/log";
import { detectLanguage, isLanguage, type Language } from "@/domain/language";
import { parseAssistantState } from "./state";
import { createAnthropicModel } from "./anthropic-model";
import { createOpenAiModel } from "./openai-model";
import { availableTools, createToolExecutor, type ToolContext } from "@/tools/conversation";
import { modelCallCostEur, modelUsageCostEur, totalTokens } from "@/domain/pricing";
import { customerTexts, disclosure, voiceFromBusiness } from "@/domain/voice";

export type EngineDeps = {
  /** Service-Client – alle Zugriffe werden auf businessId begrenzt */
  db: Db;
  config: AppConfig;
  adapter?: ModelAdapter;
  now?: () => Date;
  /** Nur für Tests: Stripe-Client mit Fake-Netz (Anzahlungen) */
  stripe?: import("stripe").default | null;
};

export type InboundMessage = {
  businessId: string;
  conversationId: string;
  text: string;
  provider: "simulator" | "whatsapp" | "chatwoot";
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

export const FOLLOWUP_DELAY_MS = 24 * 60 * 60 * 1000;
/**
 * Anbieter für einen Betrieb: der gewünschte, sofern er serverseitig freigegeben ist – sonst der Standard.
 * Ein Wunsch nach einem nicht freigegebenen Anbieter schaltet nie ein Modell frei.
 */
export function resolveProvider(config: AppConfig, preferred?: string | null): AppConfig["assistant"]["provider"] {
  const a = config.assistant;
  if (a.provider === "mock") return "mock";
  if ((preferred === "anthropic" || preferred === "openai") && a.available?.includes(preferred)) return preferred;
  return a.provider;
}

export function getModelAdapter(config: AppConfig, preferred?: string | null): ModelAdapter {
  const a = { ...config.assistant, provider: resolveProvider(config, preferred) };
  if (a.provider === "anthropic") {
    if (!a.anthropicApiKey || !a.anthropicModel) throw new Error("Anthropic ist nicht vollständig konfiguriert");
    return createAnthropicModel({ apiKey: a.anthropicApiKey, model: a.anthropicModel, timeoutMs: a.timeoutMs });
  }
  if (a.provider === "openai") {
    // Die Konfigurationsprüfung stellt sicher: Connected-Modus, bestätigtes Modell, geprüfte Bedingungen
    if (!a.openaiApiKey || !a.openaiModel) throw new Error("OpenAI ist nicht vollständig konfiguriert");
    return createOpenAiModel({ apiKey: a.openaiApiKey, model: a.openaiModel, timeoutMs: a.timeoutMs });
  }
  return createMockModel();
}

/** Erfasst einen Modellaufruf als Nutzung: Kosten aus Ein-/Ausgabe- und Cache-Tokens des Anbieters, sonst die alte Pauschale. */
async function recordModelUsage(db: Db, config: AppConfig, adapter: ModelAdapter, businessId: string, usage: ModelUsage | undefined) {
  if (!usage) return;
  const provider = adapter.name.split(":")[0] as "anthropic" | "openai";
  const prices = config.costs.model?.[provider];
  const tokens = totalTokens(usage);
  await db.from("usage_events").insert({
    business_id: businessId,
    kind: "model_call",
    units: tokens,
    cached_units: usage.cacheReadTokens ?? 0,
    cost_eur: prices ? modelUsageCostEur(usage, prices) : modelCallCostEur(tokens, config.costs.modelEurPer1kTokens),
  });
}

async function loadContext(db: Db, businessId: string, conversationId: string) {
  const { data: conv, error } = await db
    .from("conversations")
    .select("id, business_id, contact_id, status, ai_epoch, assistant_state, summary, summary_upto, language, businesses(name, assistant_name, address_form, assistant_enabled, branch_code, external_booking_url, assistant_provider, federal_state, closed_on_holidays, review_request_enabled, review_url), contacts(phone, display_name)")
    .eq("id", conversationId)
    .eq("business_id", businessId)
    .single();
  if (error || !conv) throw new Error("Gespräch nicht gefunden");
  const { count } = await db
    .from("messages")
    .select("id", { count: "exact", head: true })
    .eq("business_id", businessId)
    .eq("conversation_id", conversationId)
    .eq("role", "assistant");
  return { conv, hasAssistantMessage: (count ?? 0) > 0 };
}

const flaggedHealth = (meta: unknown) => (meta as { possible_health_data?: boolean } | null)?.possible_health_data === true;

/**
 * Kontextfenster: nur die letzten `limit` Nachrichten (Keyset über den Index conversation_id, created_at) –
 * unabhängig von der Länge des Gesprächs. Nachrichten mit möglicher Gesundheitsangabe gehen auch später
 * nie an das Modell; an ihrer Stelle steht ein Platzhalter.
 */
async function buildHistory(db: Db, businessId: string, conversationId: string, limit: number) {
  const { data } = await db
    .from("messages")
    .select("role, body, meta, created_at")
    .eq("business_id", businessId)
    .eq("conversation_id", conversationId)
    .in("role", ["customer", "assistant", "staff"])
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit);
  const rows = (data ?? []).reverse();
  const history: ModelMessage[] = rows.map((m) => {
    const body = flaggedHealth(m.meta) ? HEALTH_PLACEHOLDER : m.body;
    return m.role === "customer"
      ? { role: "user" as const, content: body.slice(0, 1000) }
      : { role: "assistant" as const, content: (m.role === "staff" ? `[Team] ${body}` : body).slice(0, 1000) };
  });
  // Ist das Fenster voll, beginnt davor der Teil, den die Zusammenfassung abdeckt
  return { history, windowStart: rows.length >= limit ? rows[0]?.created_at : undefined };
}

/**
 * Schreibt die Zusammenfassung fort: alles vor dem Kontextfenster, das noch nicht zusammengefasst ist.
 * Läuft nach der Antwort (kostet die Kundin keine Wartezeit) und nur, wenn sich genug angesammelt hat.
 * Mit freigegebenem Modell fasst das Modell zusammen (Aufruf wird als Nutzung erfasst), sonst ein Auszug.
 */
async function updateSummary(
  db: Db,
  config: AppConfig,
  adapter: ModelAdapter,
  conv: { id: string; business_id: string; summary: string; summary_upto: string | null },
  windowStart: string | undefined,
) {
  if (!windowStart) return;
  let query = db
    .from("messages")
    .select("id, role, body, meta, created_at")
    .eq("business_id", conv.business_id)
    .eq("conversation_id", conv.id)
    .in("role", ["customer", "assistant", "staff"])
    .lt("created_at", windowStart)
    .order("created_at", { ascending: true })
    .order("id", { ascending: true })
    .limit(SUMMARY_MAX_BATCH);
  if (conv.summary_upto) query = query.gt("created_at", conv.summary_upto);
  const { data: pending } = await query;
  if (!pending || pending.length < SUMMARY_MIN_BATCH) return;

  const usable = pending
    .filter((m) => !flaggedHealth(m.meta) && !m.body.startsWith("[gelöscht]") && !m.body.startsWith("[nach Aufbewahrungsfrist"))
    .map((m) => ({ role: m.role, body: m.body }));
  let summary = conv.summary;
  if (usable.length) {
    if (adapter.isExternal && adapter.summarize) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), config.assistant.timeoutMs);
      try {
        const r = await adapter.summarize({ instructions: SUMMARY_INSTRUCTIONS, input: summaryPrompt(conv.summary, usable), signal: controller.signal });
        await recordModelUsage(db, config, adapter, conv.business_id, r.usage ?? { inputTokens: 0, outputTokens: 0 });
        const cleaned = cleanSummary(r.text);
        // Leere Antwort (z. B. Ablehnung): beim nächsten Mal erneut versuchen
        if (!cleaned) return;
        summary = cleaned;
      } finally {
        clearTimeout(timer);
      }
    } else {
      summary = extractiveSummary(conv.summary, usable);
    }
  }
  const last = pending[pending.length - 1];
  await db
    .from("conversations")
    .update({ summary, summary_upto: last.created_at, summary_upto_id: last.id })
    .eq("id", conv.id)
    .eq("business_id", conv.business_id);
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
    p_business_id: input.businessId,
    p_conversation_id: input.conversationId,
    p_body: text,
    p_provider: input.provider,
    p_external_id: input.externalId,
  });
  if (recErr || !recorded?.[0]) throw new Error("Nachricht konnte nicht gespeichert werden");
  const rec = recorded[0];
  if (rec.duplicate) return "duplicate";
  const messageId = rec.message_id!;

  const { conv, hasAssistantMessage } = await loadContext(db, input.businessId, input.conversationId);
  const voice = voiceFromBusiness(conv.businesses);
  // Sprache der Kundin: deterministisch erkannt und am Gespräch gespeichert; unklare Nachrichten ändern nichts
  const stored: Language = isLanguage(conv.language) ? conv.language : "de";
  const language = detectLanguage(text) ?? stored;
  if (language !== stored) {
    await db.from("conversations").update({ language }).eq("id", input.conversationId).eq("business_id", input.businessId);
  }
  // Ehrliche Erwartung: Übergabetexte nennen, ob das Team gerade da ist bzw. wann es wieder da ist
  const opening = await loadOpeningSetup(db, input.businessId, conv.businesses);
  const openNow = openingStatus(now, opening);
  const baseTexts = customerTexts(voice, language);
  const withOpening = (t: string) => handoffWithOpening(t, openNow, berlinYmd(now), language, voice.addressForm === "sie");
  const texts = { ...baseTexts, handoff: withOpening(baseTexts.handoff), assistantOff: withOpening(baseTexts.assistantOff) };
  let disclosed = hasAssistantMessage;
  const withDisclosure = (body: string) => {
    if (disclosed) return body;
    disclosed = true;
    return `${disclosure(voice, language)} ${body}`;
  };
  const appendAssistant = async (body: string, meta: Record<string, unknown> = {}) => {
    const { data } = await db.rpc("assistant_append_message", {
      p_business_id: input.businessId,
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
      p_business_id: input.businessId,
      p_contact_id: conv.contact_id,
      p_conversation_id: input.conversationId,
      p_message_id: messageId,
    });
    if (isNew && conv.status === "ai_active") {
      await appendAssistant(texts.optOutConfirmation, { kind: "opt_out_confirmation" });
      return "opt_out_confirmed";
    }
    return "opt_out_recorded";
  }

  // 2. Nur antworten, wenn die KI zuständig ist
  if (conv.status !== "ai_active") return "silent";

  if (!conv.businesses?.assistant_enabled) {
    await db.rpc("assistant_handoff", {
      p_business_id: input.businessId,
      p_conversation_id: input.conversationId,
      p_expected_epoch: conv.ai_epoch,
      p_reason: "Assistenz ist deaktiviert",
      p_customer_text: texts.assistantOff,
    });
    return "assistant_disabled";
  }

  const ctx: ToolContext = {
    db,
    config,
    businessId: input.businessId,
    conversationId: input.conversationId,
    contactId: conv.contact_id,
    epoch: conv.ai_epoch,
    now,
    customerText: text,
    state: parseAssistantState(conv.assistant_state),
    withDisclosure,
    appendAssistant,
    voice,
    texts,
    opening,
    stripe: deps.stripe,
    reviewRequests: Boolean(conv.businesses?.review_request_enabled && conv.businesses.review_url),
  };
  const saveState = (state: AssistantState) =>
    db.rpc("assistant_set_state", {
      p_business_id: input.businessId,
      p_conversation_id: input.conversationId,
      p_expected_epoch: conv.ai_epoch,
      p_state: state as never,
    });

  // 3. Antwort auf die Einwilligungsfrage – wird deterministisch ausgewertet, nie vom Modell
  if (ctx.state.awaiting === "followup_consent") {
    if (isAffirmative(text)) {
      const due = new Date(now.getTime() + FOLLOWUP_DELAY_MS).toISOString();
      const { data: created } = await db.rpc("followup_grant_consent", {
        p_business_id: input.businessId,
        p_contact_id: conv.contact_id,
        p_conversation_id: input.conversationId,
        p_message_id: messageId,
        p_due_at: due,
      });
      await appendAssistant(created ? texts.consentConfirmed : texts.consentNotPossible, { kind: "followup_consent" });
      await saveState({});
      return "followup_consent";
    }
    if (isNegative(text)) {
      await appendAssistant(texts.consentDeclined, { kind: "followup_consent" });
      await saveState({});
      return "followup_consent";
    }
    ctx.state = { ...ctx.state, awaiting: undefined };
  }

  // 3b. Einwilligung in die Bewertungsbitte – ebenfalls deterministisch
  if (ctx.state.awaiting === "review_consent") {
    const yes = isAffirmative(text);
    if (yes || isNegative(text)) {
      await db.rpc("review_record_consent", {
        p_business_id: input.businessId,
        p_contact_id: conv.contact_id,
        p_conversation_id: input.conversationId,
        p_message_id: messageId,
        p_granted: yes,
      });
      await appendAssistant(yes ? texts.reviewConsentYes : texts.reviewConsentNo, { kind: "review_consent" });
      await saveState({});
      return "followup_consent";
    }
    ctx.state = { ...ctx.state, awaiting: undefined };
  }

  // 4. Mögliche Gesundheitsangaben: nicht an das Modell senden, keine Empfehlung
  if (mentionsHealth(text, language)) {
    await db
      .from("messages")
      .update({ meta: { possible_health_data: true } })
      .eq("id", messageId)
      .eq("business_id", input.businessId);
    if (await appendAssistant(texts.healthReply, { kind: "health_notice" })) {
      await saveState({ awaiting: "handoff_offer" });
    }
    return "health_notice";
  }

  // 5. Modell mit Werkzeugen
  const adapter = deps.adapter ?? getModelAdapter(config, conv.businesses?.assistant_provider);
  if (adapter.isExternal) {
    const since = berlinToUtc(berlinYmd(now), "00:00").toISOString();
    const { count } = await db
      .from("usage_events")
      .select("id", { count: "exact", head: true })
      .eq("business_id", input.businessId)
      .eq("kind", "model_call")
      .gte("created_at", since);
    if ((count ?? 0) >= config.assistant.dailyModelCallLimit) {
      await db.rpc("assistant_handoff", {
        p_business_id: input.businessId,
        p_conversation_id: input.conversationId,
        p_expected_epoch: conv.ai_epoch,
        p_reason: "Tageslimit der Assistenz erreicht",
        p_customer_text: withDisclosure(texts.handoff),
      });
      return "handed_off";
    }
  }

  const { data: resources } = await db.from("resources").select("name").eq("business_id", input.businessId).eq("active", true);
  const [pkg, { data: services }] = await Promise.all([
    getBranchPackage(db, conv.businesses?.branch_code ?? ""),
    // Reihenfolge des Pakets: die erste Leistung ist der Standard. Fehler nicht verschlucken –
    // ohne Leistungen würde die Assistentin eine falsche Leistung annehmen.
    db.from("services").select("code, name, max_party").eq("business_id", input.businessId).eq("active", true).order("sort").order("name").throwOnError(),
  ]);
  const branch: PromptBranch = {
    name: pkg.name,
    bookingModel: pkg.booking_model,
    vocabulary: pkg.vocabulary,
    membershipFlow: pkg.features.membership_flow === true,
    topics: questionnaireFor(pkg).map((q) => ({ key: q.key, title: q.title })),
    services: (services ?? []).map((s) => ({ code: s.code, name: s.name, maxParty: s.max_party })),
    leadFields: pkg.lead_fields,
    dayRental: pkg.booking_model === "stay" && isDayRental(pkg.resources[0]?.kind ?? ""),
    externalBooking: Boolean(conv.businesses?.external_booking_url),
  };
  const tools = availableTools(branch);
  const modelContext: ModelContext = {
    today: berlinYmd(now),
    nowLabel: formatBerlin(now, "EEEE, d. MMMM yyyy, HH:mm"),
    state: ctx.state,
    availableTools: tools,
    language,
    resourceNames: (resources ?? []).map((t) => t.name),
    branch,
    known: { phone: Boolean(conv.contacts?.phone), name: Boolean(usableContactName(conv.contacts?.display_name)) },
  };
  const { history, windowStart } = await buildHistory(db, input.businessId, input.conversationId, config.assistant.maxHistoryMessages);
  const messages: ModelMessage[] = [
    { role: "system", content: buildSystemPrompt(voice, branch) },
    { role: "system", content: buildContextMessage(modelContext) },
    // Älteres steht nicht im Fenster, sondern in der gespeicherten Zusammenfassung
    ...(conv.summary.trim() ? [{ role: "system" as const, content: `Bisheriger Verlauf (Zusammenfassung, ältere Nachrichten):\n${conv.summary.trim()}` }] : []),
    ...history,
  ];
  // Zusammenfassung nach der Antwort fortschreiben; ein Fehler dabei darf die Antwort nie gefährden
  const refreshSummary = async () => {
    try {
      await updateSummary(db, config, adapter, conv, windowStart);
    } catch {
      /* nächster Versuch bei der nächsten Nachricht */
    }
  };

  const isStillActive = async () => {
    const { data } = await db
      .from("conversations")
      .select("status, ai_epoch")
      .eq("id", input.conversationId)
      .eq("business_id", input.businessId)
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

  if (adapter.isExternal) await recordModelUsage(db, config, adapter, input.businessId, result.usage);

  const audit = (action: string, details: Record<string, unknown> = {}) =>
    db.from("audit_events").insert({
      business_id: input.businessId,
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
      log.warn("assistant.failed", { reason: result.reason, provider: adapter.name });
      await audit("assistant.failed", { reason: result.reason });
      const handed = await db.rpc("assistant_handoff", {
        p_business_id: input.businessId,
        p_conversation_id: input.conversationId,
        p_expected_epoch: conv.ai_epoch,
        p_reason: `Technischer Fehler der Assistenz (${result.reason})`,
        p_customer_text: withDisclosure(texts.failure),
      });
      return handed.data ? "handed_off" : "discarded";
    }
    case "reply": {
      const text = sanitizeAssistantText(result.text, [new URL(config.baseUrl).origin]);
      if (!text) {
        await audit("assistant.failed", { reason: "empty_reply" });
        const handed = await db.rpc("assistant_handoff", {
          p_business_id: input.businessId,
          p_conversation_id: input.conversationId,
          p_expected_epoch: conv.ai_epoch,
          p_reason: "Leere Antwort der Assistenz",
          p_customer_text: withDisclosure(texts.failure),
        });
        return handed.data ? "handed_off" : "discarded";
      }
      const sent = await appendAssistant(text, result.awaiting ? { awaiting: result.awaiting } : {});
      if (!sent) {
        await audit("assistant.reply_discarded", { reason: "conversation_changed" });
        return "discarded";
      }
      const next: AssistantState = { ...ctx.state, awaiting: result.awaiting };
      if (ctx.postReply && (await appendAssistant(ctx.postReply.text, { kind: "server_question" }))) {
        next.awaiting = ctx.postReply.awaiting;
      }
      if (result.bookingService) next.bookingService = result.bookingService;
      if (result.bookingParty) next.bookingParty = result.bookingParty;
      // Zwischenstand einer Anfrage (nur Mock): ausschließlich Felder des Pakets, bereinigt
      if (result.lead === null) delete next.lead;
      else if (result.lead && branch.bookingModel === "lead") {
        const asking = pkg.lead_fields.some((f) => f.key === result.lead?.asking) ? result.lead.asking : undefined;
        next.lead = { fields: { ...(next.lead?.fields ?? {}), ...cleanLeadFields(result.lead.fields, pkg.lead_fields) }, ...(asking ? { asking } : {}) };
      }
      if (next.awaiting !== "lead_field" && next.lead) delete next.lead.asking;
      if (!next.awaiting) delete next.awaiting;
      // Vormerkungen gelten genau bis zur nächsten Kundennachricht: frisch gesetzt bleiben sie, sonst verfallen sie.
      // (Echte Modelle setzen kein „awaiting“ – deshalb zählt, was die Werkzeuge in diesem Lauf vorgemerkt haben.)
      if (!ctx.fresh?.slot && next.awaiting !== "booking_confirmation") delete next.pendingSlotId;
      if (!ctx.fresh?.booking && next.awaiting !== "cancel_confirmation") delete next.pendingBookingRef;
      if (!ctx.fresh?.waitlist && next.awaiting !== "waitlist_offer") delete next.waitlistWish;
      if (result.dropBookingIntent) {
        delete next.rescheduleRef;
        delete next.bookingIntent;
        delete next.pendingBookingRef;
      }
      await saveState(next);
      await refreshSummary();
      return "replied";
    }
  }
}
