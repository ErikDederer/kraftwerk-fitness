import "server-only";
import type { PromptBranch } from "@/assistant/prompt";
import type { ToolExecutor, ToolOutcome } from "@/assistant/runner";
import type { ToolArgs, ToolName } from "@/tools/schemas";
import type { AssistantState, Awaiting } from "@/assistant/types";
import type { CustomerTexts, BusinessVoice } from "@/domain/voice";
import type { AppConfig } from "@/server/config";
import type { Db } from "@/server/supabase/clients";
import { bookingHandlers } from "./booking";
import { membershipHandlers } from "./membership";

/**
 * Vertrauenswürdiger Kontext eines Assistenzlaufs. businessId, conversationId und contactId
 * stammen aus der Datenbank (über den Kanal ermittelt) – nie aus Modellargumenten.
 * `db` ist der Service-Client: Jede Abfrage MUSS auf businessId begrenzt sein.
 */
export type ToolContext = {
  db: Db;
  config: AppConfig;
  businessId: string;
  conversationId: string;
  contactId: string;
  epoch: number;
  now: Date;
  /** Text der aktuellen Kundennachricht (für serverseitige Bestätigungsprüfungen) */
  customerText: string;
  /** Wird von Werkzeugen fortgeschrieben und nach dem Lauf gespeichert */
  state: AssistantState;
  /** Fügt die KI-Offenlegung hinzu, falls dies die erste Assistenz-Nachricht ist */
  withDisclosure: (text: string) => string;
  /** Sendet eine zusätzliche Assistenz-Nachricht (gesichert über ai_epoch) */
  appendAssistant: (body: string, meta?: Record<string, unknown>) => Promise<boolean>;
  /** Stimme des Betriebs (Name, Assistenz, Anrede) und daraus abgeleitete feste Texte */
  voice: BusinessVoice;
  texts: CustomerTexts;
  /** Vom Server festgelegte Folgefrage nach der Antwort (z. B. Einwilligung in eine Erinnerung) */
  postReply?: { text: string; awaiting: Awaiting };
};

export type Handler<N extends ToolName> = (ctx: ToolContext, args: ToolArgs<N>) => Promise<ToolOutcome>;
export type HandlerMap = { [N in ToolName]?: Handler<N> };

const baseHandlers: HandlerMap = {
  async get_business_information(ctx, { topic }) {
    const { data, error } = await ctx.db
      .from("knowledge_items")
      .select("title, content")
      .eq("business_id", ctx.businessId)
      .eq("key", topic)
      .maybeSingle();
    if (error) return { result: { error: "Information derzeit nicht verfügbar" } };
    if (!data || !data.content.trim()) return { result: { topic, content: "" } };
    return { result: { topic, title: data.title, content: data.content } };
  },

  async handoff_to_staff(ctx, { reason }) {
    const { error } = await ctx.db.rpc("assistant_handoff", {
      p_business_id: ctx.businessId,
      p_conversation_id: ctx.conversationId,
      p_expected_epoch: ctx.epoch,
      p_reason: reason,
      p_customer_text: ctx.withDisclosure(ctx.texts.handoff),
    });
    if (error) return { result: { error: "Übergabe fehlgeschlagen" } };
    ctx.state = {};
    return { result: { status: "handed_off" }, terminal: true };
  },
};

const handlers: HandlerMap = { ...baseHandlers, ...bookingHandlers, ...membershipHandlers };

const MEMBERSHIP_TOOLS: ToolName[] = ["get_membership_status", "get_membership_link"];
const BOOKING_TOOLS: ToolName[] = ["get_available_slots", "select_slot", "book_appointment"];

/** Werkzeuge je Branchenpaket: Online-Anmeldung nur mit membership_flow, Kalender nicht bei Leads. */
export function availableTools(branch?: Pick<PromptBranch, "bookingModel" | "membershipFlow">): ToolName[] {
  const all = Object.keys(handlers) as ToolName[];
  if (!branch) return all;
  return all.filter(
    (t) => (branch.membershipFlow || !MEMBERSHIP_TOOLS.includes(t)) && (branch.bookingModel !== "lead" || !BOOKING_TOOLS.includes(t)),
  );
}

export function createToolExecutor(ctx: ToolContext): ToolExecutor {
  return async (name, args) => {
    const handler = handlers[name] as Handler<typeof name> | undefined;
    if (!handler) return { result: { error: "Werkzeug nicht verfügbar" } };
    try {
      return await handler(ctx, args as never);
    } catch {
      return { result: { error: "Interner Fehler" } };
    }
  };
}
