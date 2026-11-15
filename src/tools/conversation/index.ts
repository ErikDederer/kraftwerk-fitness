import "server-only";
import type { PromptBranch } from "@/assistant/prompt";
import type { ToolExecutor, ToolOutcome } from "@/assistant/runner";
import type { ToolArgs, ToolName } from "@/tools/schemas";
import type { AssistantState, Awaiting } from "@/assistant/types";
import { openingStatusLine, openingWeekText, type OpeningSetup } from "@/domain/opening";
import type { CustomerTexts, BusinessVoice } from "@/domain/voice";
import type { AppConfig } from "@/server/config";
import type { Db } from "@/server/supabase/clients";
import { bookingHandlers } from "./booking";
import { changeHandlers } from "./changes";
import { leadHandlers } from "./leads";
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
  /** Strukturierte Öffnungszeiten, Feiertage und Betriebsferien (für den Stand „jetzt geöffnet?“) */
  opening?: OpeningSetup;
  /** Stripe-Client (Anzahlungen); fehlt er, aus der Konfiguration */
  stripe?: import("stripe").default | null;
  /** Betrieb bittet nach dem Termin um eine Bewertung (Einstellung an und Link hinterlegt) */
  reviewRequests?: boolean;
  /** Vom Server festgelegte Folgefrage nach der Antwort (z. B. Einwilligung in eine Erinnerung) */
  postReply?: { text: string; awaiting: Awaiting };
  /** In diesem Lauf frisch vorgemerkt (Termin bzw. Absage) – bleibt bis zur nächsten Kundennachricht gültig */
  fresh?: { slot?: boolean; booking?: boolean; waitlist?: boolean };
};

export type Handler<N extends ToolName> = (ctx: ToolContext, args: ToolArgs<N>) => Promise<ToolOutcome>;
export type HandlerMap = { [N in ToolName]?: Handler<N> };

const baseHandlers: HandlerMap = {
  async get_info(ctx, { topic }) {
    const { data, error } = await ctx.db
      .from("knowledge_items")
      .select("title, content")
      .eq("business_id", ctx.businessId)
      .eq("key", topic)
      .maybeSingle();
    if (error) return { result: { error: "Information derzeit nicht verfügbar" } };
    if (topic === "opening_hours" && ctx.opening?.rules.length) {
      // Der Stand („jetzt geöffnet“, Feiertage, Betriebsferien) kommt vom Server, nicht aus dem Freitext
      const written = data?.content.trim() || openingWeekText(ctx.opening);
      const status = openingStatusLine(ctx.now, ctx.opening);
      return { result: { topic, title: data?.title ?? "Öffnungszeiten", content: status ? `${written}\n\n${status}` : written } };
    }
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

const handlers: HandlerMap = { ...baseHandlers, ...bookingHandlers, ...changeHandlers, ...membershipHandlers, ...leadHandlers };

const MEMBERSHIP_TOOLS: ToolName[] = ["get_membership_status", "get_membership_link"];
const BOOKING_TOOLS: ToolName[] = ["find_availability", "find_stay", "select_slot", "create_booking", "get_my_bookings", "select_booking", "cancel_booking", "join_waitlist"];

/**
 * Werkzeuge je Betrieb: Online-Anmeldung nur mit membership_flow; Kalender weder bei Leads noch mit
 * externem Buchungslink (dann get_booking_link); Anfragen nur im Lead-Modell; Zeiträume (find_stay) nur im Stay-Modell.
 */
export function availableTools(branch?: Pick<PromptBranch, "bookingModel" | "membershipFlow" | "externalBooking">): ToolName[] {
  const all = Object.keys(handlers) as ToolName[];
  // Ohne Paket (alte Tests): der ursprüngliche Werkzeugsatz
  if (!branch) return all.filter((t) => t !== "create_inquiry" && t !== "get_booking_link" && t !== "find_stay");
  const lead = branch.bookingModel === "lead";
  const external = !lead && branch.externalBooking === true;
  return all.filter((t) => {
    if (MEMBERSHIP_TOOLS.includes(t)) return branch.membershipFlow;
    if (BOOKING_TOOLS.includes(t)) {
      if (lead || external) return false;
      // Termine suchen im Slot-Modell, Zeiträume im Stay-Modell – Auswahl und Buchung sind gleich
      if (t === "find_availability") return branch.bookingModel !== "stay";
      if (t === "find_stay") return branch.bookingModel === "stay";
      // Warteliste nur für Termine mit Uhrzeit
      if (t === "join_waitlist") return branch.bookingModel !== "stay";
      return true;
    }
    if (t === "create_inquiry") return lead;
    if (t === "get_booking_link") return external;
    return true;
  });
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
