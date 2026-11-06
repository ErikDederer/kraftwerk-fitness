import type { Ymd } from "@/lib/time";

/** Offene Rückfrage der Assistenz; steuert die Auswertung der nächsten Kundennachricht. */
export const AWAITING = [
  "booking_when",
  "slot_choice",
  "booking_confirmation",
  "membership_link_offer",
  "handoff_offer",
  "followup_consent",
] as const;
export type Awaiting = (typeof AWAITING)[number];

export const SERVICE_CODES = ["probetraining", "trainingsberatung", "personal_training"] as const;
export type ServiceCode = (typeof SERVICE_CODES)[number];

/** Vom Server gespeicherter Vorschlag; nur der Server erzeugt Slot-IDs. */
export type SlotOffer = {
  slotId: string;
  trainerId: string;
  serviceId: string;
  startsAt: string;
  endsAt: string;
  label: string;
  trainerName: string;
  serviceName: string;
};

/** Persistierter Gesprächszustand (conversations.assistant_state). */
export type AssistantState = {
  awaiting?: Awaiting;
  bookingService?: ServiceCode;
  offers?: SlotOffer[];
  offersCreatedAt?: string;
  pendingSlotId?: string;
};

export type ToolCall = { id: string; name: string; arguments: string };

export type ModelMessage =
  | { role: "system"; content: string }
  | { role: "user"; content: string }
  | {
      role: "assistant";
      content: string;
      toolCalls?: ToolCall[];
      /** Unveränderte Provider-Inhalte (z. B. Thinking-Blöcke), die beim nächsten Aufruf zurückgehen müssen */
      raw?: unknown;
    }
  | { role: "tool"; toolCallId: string; name: string; content: string };

export type ModelUsage = { inputTokens: number; outputTokens: number };

export type ModelResponse =
  | { type: "tool_calls"; calls: ToolCall[]; usage?: ModelUsage; raw?: unknown }
  | {
      type: "text";
      text: string;
      /** Nur vom deterministischen Mock gesetzt; vom Server gegen eine Positivliste geprüft. */
      awaiting?: Awaiting;
      bookingService?: ServiceCode;
      usage?: ModelUsage;
    };

/** Strukturierter Kontext für den Mock; echte Modelle erhalten ihn als Systemnachricht. */
export type ModelContext = {
  today: Ymd;
  nowLabel: string;
  state: AssistantState;
  availableTools: string[];
  trainerNames: string[];
  /** Branchenpaket (Begriffe, Buchungsmodell, Wissensthemen); fehlt nur in alten Tests */
  branch?: import("./prompt").PromptBranch;
};

export type ToolSpecForModel = { name: string; description: string; parameters: Record<string, unknown> };

export interface ModelAdapter {
  readonly name: string;
  readonly isExternal: boolean;
  complete(req: {
    messages: ModelMessage[];
    tools: ToolSpecForModel[];
    context: ModelContext;
    signal: AbortSignal;
  }): Promise<ModelResponse>;
}
