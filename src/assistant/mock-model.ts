import { parseDateHint } from "@/domain/date-hints";
import { isAffirmative, isGreetingOnly, isNegative, normalize, u, wantsHuman } from "@/domain/intents";
import type { KNOWLEDGE_TOPICS } from "@/tools/schemas";
import type { ModelAdapter, ModelContext, ModelMessage, ModelResponse, ServiceCode, ToolCall } from "./types";

/**
 * Deterministischer „Modell“-Adapter für Demo und Tests.
 * Er spricht dasselbe Protokoll wie ein echtes Modell (Werkzeugaufrufe → Text),
 * sodass Werkzeugvalidierung, Limits und Serverprüfungen identisch durchlaufen werden.
 */

type Topic = (typeof KNOWLEDGE_TOPICS)[number];

const TOPIC_PATTERNS: [Topic, RegExp][] = [
  ["pricing", u(/\b(preis\w*|kost\w*|tarif\w*|beitrag|gebühr\w*|mitgliedschaft|was zahl\w*|wie teuer|abo)\b/)],
  ["opening_hours", u(/\b(öffnungszeit\w*|geöffnet|offen|aufhaben|schließ\w*|wann (habt|seid|ist))\b/)],
  ["address", u(/\b(adresse|wo (seid|ist|finde)|anfahrt|parken|haltestelle|anreise)\b/)],
  ["what_to_bring", u(/\b(mitbringen|mitnehmen|brauche ich|handtuch|schuhe)\b/)],
  ["booking_rules", u(/\b(absagen|stornier\w*|verschieben|regeln|im voraus)\b/)],
  ["services", u(/\b(leistung\w*|angebot\w*|was bietet|kurse|personal training kost)\b/)],
];

const BOOKING_RE = u(/\b(buchen|termin\w*|probetraining|probe\w*|ausprobieren|vorbeikommen|beratung|personal ?training|einweisung)\b/);
const MEMBERSHIP_STATUS_RE = u(/\b(status|bin ich (schon )?mitglied|anmeldung (ist )?(durch|abgeschlossen|fertig)|hat (es|das) geklappt)\b/);

function detectService(t: string): ServiceCode | undefined {
  if (u(/\bpersonal ?training\b/).test(t)) return "personal_training";
  if (u(/\b(beratung|trainingsplan)\b/).test(t)) return "trainingsberatung";
  if (u(/\b(probetraining|probe\w*|ausprobieren|einweisung)\b/).test(t)) return "probetraining";
  return undefined;
}

function detectSlotChoice(t: string, ctx: ModelContext): string | undefined {
  const offers = ctx.state.offers ?? [];
  if (offers.length === 0) return undefined;
  const ordinals: [RegExp, number][] = [
    [u(/^(1|eins|erste[nrs]?|den ersten|die erste|option 1|nummer 1|nr\.? ?1)\b/), 0],
    [u(/^(2|zwei|zweite[nrs]?|den zweiten|die zweite|option 2|nummer 2|nr\.? ?2)\b/), 1],
    [u(/^(3|drei|dritte[nrs]?|den dritten|die dritte|option 3|nummer 3|nr\.? ?3)\b/), 2],
  ];
  const clean = t.replace(/^(gerne |ich nehme |lieber |dann )+/, "");
  for (const [re, idx] of ordinals) if (re.test(clean) && offers[idx]) return offers[idx].slotId;
  const time = /\b(\d{1,2})(?::(\d{2}))?\s*(uhr)?\b/.exec(t);
  if (time) {
    const hm = `${time[1].padStart(2, "0")}:${time[2] ?? "00"}`;
    const match = offers.find((o) => o.label.includes(`${hm} Uhr`));
    if (match) return match.slotId;
  }
  return undefined;
}

function lastUserText(messages: ModelMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role === "user") return m.content;
  }
  return "";
}

function toolResultsThisTurn(messages: ModelMessage[]) {
  const results: { name: string; data: Record<string, unknown> }[] = [];
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role === "user") break;
    if (m.role === "tool") results.unshift({ name: m.name, data: JSON.parse(m.content) as Record<string, unknown> });
  }
  return results;
}

let callCounter = 0;
function call(name: string, args: Record<string, unknown> = {}): ModelResponse {
  callCounter += 1;
  const c: ToolCall = { id: `mock_${callCounter}`, name, arguments: JSON.stringify(args) };
  return { type: "tool_calls", calls: [c] };
}

const HELP =
  "Ich kann dir Fragen zu Öffnungszeiten, Tarifen, Leistungen und Anfahrt beantworten, ein Probetraining oder eine Beratung buchen oder dich mit unserem Team verbinden. Was möchtest du wissen?";
const UNKNOWN =
  "Dazu habe ich leider keine verlässliche Information. Soll ich dich mit unserem Team verbinden?";
const ASK_WHEN =
  "Gern! An welchem Tag und zu welcher Tageszeit passt es dir am besten? Zum Beispiel „morgen Nachmittag“ oder „Freitag um 17 Uhr“.";

function afterTools(results: { name: string; data: Record<string, unknown> }[], ctx: ModelContext): ModelResponse {
  const last = results[results.length - 1];
  const d = last.data;
  if (typeof d.error === "string") {
    return { type: "text", text: UNKNOWN, awaiting: "handoff_offer" };
  }
  switch (last.name) {
    case "get_studio_information": {
      const content = String(d.content ?? "").trim();
      if (!content) return { type: "text", text: UNKNOWN, awaiting: "handoff_offer" };
      if (d.topic === "pricing" && ctx.availableTools.includes("get_membership_link")) {
        return {
          type: "text",
          text: `Unsere aktuellen Tarife:\n${content}\n\nSoll ich dir den Link zur Online-Anmeldung schicken?`,
          awaiting: "membership_link_offer",
        };
      }
      return { type: "text", text: `${content}\n\nKann ich dir sonst noch helfen?` };
    }
    case "get_available_slots": {
      const slots = (d.slots as { slot_id: string; label: string; trainer: string }[] | undefined) ?? [];
      if (slots.length === 0) {
        return {
          type: "text",
          text: "Für diesen Zeitraum habe ich leider keinen freien Termin gefunden. Magst du einen anderen Tag oder eine andere Tageszeit nennen?",
          awaiting: "booking_when",
          bookingService: ctx.state.bookingService,
        };
      }
      const lines = slots.map((s, i) => `${i + 1}. ${s.label} bei ${s.trainer}`).join("\n");
      return {
        type: "text",
        text: `Ich habe folgende freie Termine für dein ${String(d.service)} gefunden:\n${lines}\n\nWelcher passt dir? Antworte einfach mit der Nummer.`,
        awaiting: "slot_choice",
      };
    }
    case "select_slot":
      return {
        type: "text",
        text: `Zur Bestätigung:\n• ${String(d.service)} (${String(d.duration_minutes)} Min.)\n• ${String(d.label)}\n• bei ${String(d.trainer)}\n\nSoll ich den Termin verbindlich buchen? (Ja/Nein)`,
        awaiting: "booking_confirmation",
      };
    case "book_appointment":
      if (d.status === "booked" || d.status === "already_booked") {
        return {
          type: "text",
          text: `Dein Termin ist bestätigt: ${String(d.service)} am ${String(d.label)} bei ${String(d.trainer)}. Wir freuen uns auf dich!`,
        };
      }
      if (d.status === "conflict") {
        return {
          type: "text",
          text: "Dieser Termin wurde leider gerade vergeben. An welchem Tag und zu welcher Tageszeit soll ich nach Alternativen suchen?",
          awaiting: "booking_when",
          bookingService: ctx.state.bookingService,
        };
      }
      return { type: "text", text: "Das hat leider nicht geklappt. Soll ich dich mit unserem Team verbinden?", awaiting: "handoff_offer" };
    case "get_membership_status":
      return {
        type: "text",
        text: String(d.message ?? UNKNOWN),
        awaiting: d.status === "not_sent" ? "membership_link_offer" : d.status === "unknown" ? "handoff_offer" : undefined,
      };
    case "get_membership_link":
      if (d.status === "already_member") {
        return { type: "text", text: "Laut unserem System bist du bereits Mitglied. Kann ich dir sonst helfen?" };
      }
      return {
        type: "text",
        text: "Ich habe dir den Link zur Online-Anmeldung geschickt. Der Vertrag wird direkt beim Anbieter abgeschlossen – erst nach dem Abschluss dort ist die Mitgliedschaft aktiv.",
      };
    default:
      return { type: "text", text: UNKNOWN, awaiting: "handoff_offer" };
  }
}

function slotSearch(text: string, ctx: ModelContext, service: ServiceCode): ModelResponse | undefined {
  const hint = parseDateHint(text, ctx.today);
  if (!hint) return undefined;
  const trainer = ctx.trainerNames.find((n) => normalize(text).includes(normalize(n.split(" ")[0])));
  return call("get_available_slots", {
    service,
    date_from: hint.dateFrom,
    date_to: hint.dateTo,
    time_of_day: hint.timeOfDay,
    ...(hint.around ? { around: hint.around } : {}),
    ...(trainer ? { trainer_name: trainer } : {}),
  });
}

export function createMockModel(): ModelAdapter {
  return {
    name: "mock",
    isExternal: false,
    async complete({ messages, context: ctx }): Promise<ModelResponse> {
      const results = toolResultsThisTurn(messages);
      if (results.length > 0) return afterTools(results, ctx);

      const text = lastUserText(messages);
      const t = normalize(text);
      const has = (tool: string) => ctx.availableTools.includes(tool);
      const awaiting = ctx.state.awaiting;

      if (wantsHuman(t)) return call("handoff_to_staff", { reason: "Wunsch nach persönlichem Gespräch" });

      // Antworten auf offene Rückfragen
      if (awaiting === "handoff_offer") {
        if (isAffirmative(t)) return call("handoff_to_staff", { reason: "Frage ohne verlässliche Information" });
        if (isNegative(t)) return { type: "text", text: "Alles klar. Kann ich dir sonst noch helfen?" };
      }
      if (awaiting === "membership_link_offer" && has("get_membership_link")) {
        if (isAffirmative(t)) return call("get_membership_link");
        if (isNegative(t)) return { type: "text", text: "Kein Problem. Melde dich gern, wenn du Fragen hast." };
      }
      if (awaiting === "booking_confirmation" && ctx.state.pendingSlotId && has("book_appointment")) {
        if (isAffirmative(t)) return call("book_appointment", { slot_id: ctx.state.pendingSlotId });
        if (isNegative(t)) {
          return { type: "text", text: "Kein Problem, ich buche nichts. Möchtest du einen anderen Termin?", awaiting: "booking_when", bookingService: ctx.state.bookingService };
        }
      }
      if ((awaiting === "slot_choice" || awaiting === "booking_confirmation") && has("select_slot")) {
        const choice = detectSlotChoice(t, ctx);
        if (choice) return call("select_slot", { slot_id: choice });
      }
      if (awaiting === "booking_when" && has("get_available_slots")) {
        const search = slotSearch(text, ctx, ctx.state.bookingService ?? "probetraining");
        if (search) return search;
      }

      // Neue Anliegen
      if (has("get_membership_status") && MEMBERSHIP_STATUS_RE.test(t)) return call("get_membership_status");
      if (BOOKING_RE.test(t) && has("get_available_slots")) {
        const service = detectService(t) ?? ctx.state.bookingService ?? "probetraining";
        return slotSearch(text, ctx, service) ?? { type: "text", text: ASK_WHEN, awaiting: "booking_when", bookingService: service };
      }
      for (const [topic, re] of TOPIC_PATTERNS) {
        if (re.test(t)) return call("get_studio_information", { topic });
      }
      if (isGreetingOnly(t)) return { type: "text", text: HELP };
      if (/^(danke|vielen dank|dankeschön|merci|super danke)\b/u.test(t)) {
        return { type: "text", text: "Sehr gern! Melde dich, wenn du noch etwas brauchst." };
      }
      return { type: "text", text: UNKNOWN, awaiting: "handoff_offer" };
    },
  };
}
