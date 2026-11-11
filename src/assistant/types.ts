import type { Ymd } from "@/lib/time";

/** Offene Rückfrage der Assistenz; steuert die Auswertung der nächsten Kundennachricht. */
export const AWAITING = [
  "booking_when",
  "slot_choice",
  "booking_confirmation",
  "membership_link_offer",
  "handoff_offer",
  "followup_consent",
  "lead_field",
  "booking_choice",
  "cancel_confirmation",
  "waitlist_offer",
  "review_consent",
] as const;
export type Awaiting = (typeof AWAITING)[number];

/** Leistungscode aus dem Branchenpaket bzw. der Tabelle services (z. B. „probetraining“, „tisch“, „reifenwechsel“). */
export const SERVICE_CODE_RE = /^[a-z][a-z0-9_-]{1,39}$/;
export type ServiceCode = string;

/** Vom Server gespeicherter Vorschlag; nur der Server erzeugt Slot-IDs. */
export type SlotOffer = {
  slotId: string;
  resourceId: string;
  serviceId: string;
  startsAt: string;
  endsAt: string;
  label: string;
  resourceName: string;
  serviceName: string;
  /** Personenzahl (Tisch, Kursplätze) */
  partySize?: number;
  /** Aufenthalt/Miete über Kalendertage (Stay-Modell): An- und Abreisetag */
  stay?: { from: Ymd; to: Ymd };
};

/** Persistierter Gesprächszustand (conversations.assistant_state). */
export type AssistantState = {
  awaiting?: Awaiting;
  bookingService?: ServiceCode;
  /** Zuletzt genannte Personenzahl (z. B. „Tisch für 4“) */
  bookingParty?: number;
  offers?: SlotOffer[];
  offersCreatedAt?: string;
  pendingSlotId?: string;
  /** Anfrage in Arbeit (Lead-Modus): bisherige Angaben und das Feld, nach dem zuletzt gefragt wurde */
  lead?: LeadDraft;
  /** Kommende Buchungen dieses Kontakts (B1–B3), zuletzt vom Server aufgelistet – für Absage und Umbuchung */
  myBookings?: BookingRef[];
  bookingIntent?: BookingIntent;
  /** Zur Absage vorgemerkt, wartet auf ausdrückliche Bestätigung */
  pendingBookingRef?: string;
  /** Wird verschoben: Nach der neuen Buchung sagt der Server diese Buchung ab */
  rescheduleRef?: string;
  /** Zuletzt erfolglose Suche – nur dafür darf ein Eintrag in die Warteliste entstehen */
  waitlistWish?: import("@/domain/waitlist").WaitlistWish;
};

export type BookingIntent = "cancel" | "reschedule" | "info";
/** Vom Server gespeicherter Verweis auf eine Buchung; nur der Server erzeugt die Kennungen. */
export type BookingRef = {
  ref: string;
  bookingId: string;
  label: string;
  resourceName: string;
  serviceName: string;
  serviceCode?: ServiceCode;
  partySize?: number;
  stay?: boolean;
};

export type LeadDraft = { fields: Record<string, string>; asking?: string };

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

/**
 * Tokens eines Modellaufrufs. inputTokens = voll berechnete Eingabe (ohne Cache);
 * cacheReadTokens = aus dem Prompt-Cache gelesen (günstiger), cacheWriteTokens = in den Cache geschrieben.
 */
export type ModelUsage = { inputTokens: number; outputTokens: number; cacheReadTokens?: number; cacheWriteTokens?: number };

export type ModelResponse =
  | { type: "tool_calls"; calls: ToolCall[]; usage?: ModelUsage; raw?: unknown }
  | {
      type: "text";
      text: string;
      /** Nur vom deterministischen Mock gesetzt; vom Server gegen eine Positivliste geprüft. */
      awaiting?: Awaiting;
      bookingService?: ServiceCode;
      bookingParty?: number;
      /** Nur vom Mock: Zwischenstand einer Anfrage (null = verwerfen); der Server prüft die Felder gegen das Paket. */
      lead?: LeadDraft | null;
      /** Nur vom Mock: Absage/Umbuchung abgebrochen – Vormerkungen verwerfen */
      dropBookingIntent?: boolean;
      usage?: ModelUsage;
    };

/** Strukturierter Kontext für den Mock; echte Modelle erhalten ihn als Systemnachricht. */
export type ModelContext = {
  today: Ymd;
  nowLabel: string;
  state: AssistantState;
  availableTools: string[];
  /** Sprache der Kundin (vom Server erkannt); fehlt = Deutsch */
  language?: import("@/domain/language").Language;
  resourceNames: string[];
  /** Branchenpaket (Begriffe, Buchungsmodell, Wissensthemen); fehlt nur in alten Tests */
  branch?: import("./prompt").PromptBranch;
  /** Was über den Kontakt schon bekannt ist – nur als Ja/Nein, keine Daten (Telefonnummer nicht erneut erfragen) */
  known?: { phone: boolean; name: boolean };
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
  /**
   * Freitext ohne Werkzeuge (für die fortlaufende Zusammenfassung). Fehlt die Methode (Mock),
   * fasst der Server ohne Modell zusammen.
   */
  summarize?(req: { instructions: string; input: string; signal: AbortSignal }): Promise<{ text: string; usage?: ModelUsage }>;
}
