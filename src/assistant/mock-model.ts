import { parseDateHint } from "@/domain/date-hints";
import { isAffirmative, isGreetingOnly, isNegative, normalize, u, wantsHuman } from "@/domain/intents";
import type { KNOWLEDGE_TOPICS } from "@/tools/schemas";
import type { ModelAdapter, ModelContext, ModelMessage, ModelResponse, ServiceCode, ToolCall } from "./types";

/**
 * Deterministischer „Modell“-Adapter für Demo und Tests.
 * Er spricht dasselbe Protokoll wie ein echtes Modell (Werkzeugaufrufe → Text),
 * sodass Werkzeugvalidierung, Limits und Serverprüfungen identisch durchlaufen werden.
 */

/** Wissensthema (key eines Wissensbausteins). Paketthemen ergänzen die Grundthemen. */
type Topic = (typeof KNOWLEDGE_TOPICS)[number] | (string & {});

const TOPIC_PATTERNS: [Topic, RegExp][] = [
  ["pricing", u(/\b(preis\w*|kost\w*|tarif\w*|beitrag|gebühr\w*|mitgliedschaft|was zahl\w*|wie teuer|abo)\b/)],
  ["opening_hours", u(/\b(öffnungszeit\w*|geöffnet|offen|aufhaben|schließ\w*|wann (habt|seid|ist))\b/)],
  ["address", u(/\b(adresse|wo (seid|ist|finde)|anfahrt|parken|haltestelle|anreise)\b/)],
  ["what_to_bring", u(/\b(mitbringen|mitnehmen|brauche ich|handtuch|schuhe)\b/)],
  ["booking_rules", u(/\b(absagen|stornier\w*|verschieben|regeln|im voraus)\b/)],
  ["services", u(/\b(leistung\w*|angebot\w*|was bietet|kurse|personal training kost)\b/)],
  // Themen aus Branchenpaketen (fehlt der Baustein, antwortet das Modell „keine verlässliche Information“)
  ["check_in_out", u(/\b(check-?in|check-?out|anreise|abreise|einchecken|auschecken)\b/)],
  ["parking", u(/\b(parkplatz\w*|parkhaus|tiefgarage)\b/)],
  ["breakfast", u(/\b(frühstück\w*|brunch)\b/)],
  ["pets", u(/\b(haustier\w*|hund\w*|katze\w*)\b/)],
  ["cancellation", u(/\b(storno\w*|stornierungsbedingung\w*)\b/)],
  ["deposit", u(/\b(kaution|anzahlung)\b/)],
  ["minimum_age", u(/\b(mindestalter|ab wie viel jahren|wie alt muss|ab welchem alter|unter 18|minderjährig\w*)\b/)],
  ["license", u(/\b(führerschein)\b/)],
  ["insurance", u(/\b(versicherung|vollkasko|selbstbeteiligung)\b/)],
  ["mileage", u(/\b(kilometer|freikilometer|km)\b/)],
  ["allergens", u(/\b(allergi\w*|allergen\w*|gluten\w*|laktose\w*|nuss\w*)\b/)],
  ["terrace", u(/\b(terrasse|draußen sitzen|außenbereich|biergarten)\b/)],
  ["group_size", u(/\b(gruppe\w*|wie viele personen|große runde)\b/)],
  ["aftercare", u(/\b(pflege\w*|nachsorge|heilung)\b/)],
  ["design", u(/\b(entwurf|motiv|vorlage)\b/)],
];

const BOOKING_RE = u(/\b(buchen|termin\w*|probetraining|probe\w*|ausprobieren|vorbeikommen|beratung|personal ?training|einweisung)\b/);
const MEMBERSHIP_STATUS_RE = u(/\b(status|bin ich (schon )?mitglied|anmeldung (ist )?(durch|abgeschlossen|fertig)|hat (es|das) geklappt)\b/);

function detectService(t: string): ServiceCode | undefined {
  if (u(/\bpersonal ?training\b/).test(t)) return "personal_training";
  if (u(/\b(beratung|trainingsplan)\b/).test(t)) return "trainingsberatung";
  if (u(/\b(probetraining|probe\w*|ausprobieren|einweisung)\b/).test(t)) return "probetraining";
  return undefined;
}

const ORDINAL_WORDS: [RegExp, number][] = [
  [u(/\b(eins|erste[nrs]?|ersten)\b/), 0],
  [u(/\b(zwei|zweite[nrs]?|zweiten)\b/), 1],
  [u(/\b(drei|dritte[nrs]?|dritten)\b/), 2],
];

/**
 * Erkennt die Auswahl eines angebotenen Termins in einer kurzen Antwort:
 * „2“, „die 2 bitte“, „nehme 3“, „2 passt“, „lieber die zweite“, „den letzten“, „17 Uhr“, „um 9:30“.
 * Mehrdeutige Antworten (zwei verschiedene Nummern) gelten als nicht erkannt.
 */
export function detectSlotChoice(t: string, offers: { slotId: string; label: string }[]): string | undefined {
  if (offers.length === 0) return undefined;
  const text = normalize(t).replace(/[.!?,]+/g, " ").replace(/\s+/g, " ").trim();

  // 1. Uhrzeit („17 Uhr“, „9:30“, „um 17“)
  const timeRe = /(?:^|\s)(?:um\s+|gegen\s+)?(\d{1,2})(?::(\d{2}))?\s*(uhr|h)?(?=\s|$)/gu;
  const byTime = new Set<string>();
  for (const m of text.matchAll(timeRe)) {
    const h = Number(m[1]);
    const explicit = Boolean(m[2] || m[3]) || h > offers.length;
    if (!explicit || h > 23) continue;
    const hm = `${String(h).padStart(2, "0")}:${m[2] ?? "00"}`;
    const hits = offers.filter((o) => o.label.includes(`${hm} Uhr`));
    if (hits.length === 1) byTime.add(hits[0].slotId);
  }
  if (byTime.size === 1) return [...byTime][0];

  // 2. Nummer oder Ordinalzahl in einer kurzen Antwort
  if (text.split(" ").length > 8) return undefined;
  const picks = new Set<number>();
  for (const m of text.matchAll(/(?:^|\s)(?:nr\s?|nummer\s|option\s)?(\d)(?=\s|$)/gu)) {
    const n = Number(m[1]);
    if (n >= 1 && n <= offers.length) picks.add(n - 1);
  }
  for (const [re, idx] of ORDINAL_WORDS) if (re.test(text) && idx < offers.length) picks.add(idx);
  if (u(/\b(letzte[nrs]?|letzten)\b/).test(text)) picks.add(offers.length - 1);
  if (picks.size === 1) return offers[[...picks][0]].slotId;
  return undefined;
}

/** Kurze Wiederholung der Terminvorschläge, wenn die Auswahl nicht eindeutig war. */
function reofferSlots(offers: { label: string; trainerName: string }[]): ModelResponse {
  const lines = offers.map((o, i) => `${i + 1}. ${o.label} bei ${o.trainerName}`).join("\n");
  const numbers = offers.length === 1 ? "1" : `${offers.slice(0, -1).map((_, i) => i + 1).join(", ")} oder ${offers.length}`;
  return {
    type: "text",
    text: `Welchen Termin meinst du? Antworte einfach mit ${numbers}:\n${lines}`,
    awaiting: "slot_choice",
  };
}

/** Alle Wissensthemen, die in der Nachricht vorkommen (Reihenfolge wie im Text). */
export function detectTopics(t: string, known?: readonly string[]): Topic[] {
  const found: { topic: Topic; index: number }[] = [];
  for (const [topic, re] of TOPIC_PATTERNS) {
    if (known && !known.includes(topic)) continue;
    const m = re.exec(t);
    if (m) found.push({ topic, index: m.index });
  }
  return found.sort((a, b) => a.index - b.index).map((f) => f.topic);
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
function toolCall(name: string, args: Record<string, unknown> = {}): ToolCall {
  callCounter += 1;
  return { id: `mock_${callCounter}`, name, arguments: JSON.stringify(args) };
}
function call(name: string, args: Record<string, unknown> = {}): ModelResponse {
  return { type: "tool_calls", calls: [toolCall(name, args)] };
}
/** Mehrere Wissensthemen in einem Schritt abfragen (z. B. Öffnungszeiten und Preise). */
function callTopics(topics: Topic[]): ModelResponse {
  return { type: "tool_calls", calls: topics.slice(0, 3).map((topic) => toolCall("get_business_information", { topic })) };
}

/** Hilfetext aus dem Branchenpaket (ohne Paket: Fitness-Standard des Prototyps für alte Tests). */
function help(ctx: ModelContext): string {
  const v = ctx.branch?.vocabulary;
  if (!v) return "Ich kann dir Fragen zu Öffnungszeiten, Preisen, Leistungen und Anfahrt beantworten, einen Termin buchen oder dich mit unserem Team verbinden. Was möchtest du wissen?";
  const action = ctx.branch?.bookingModel === "lead" ? `deine ${v.booking} aufnehmen` : `direkt für dich ${v.booking_verb}`;
  return `Ich kann dir Fragen zu Öffnungszeiten, Preisen, Leistungen und Anfahrt beantworten, ${action} oder dich mit unserem Team verbinden. Was möchtest du wissen?`;
}
const UNKNOWN =
  "Dazu habe ich leider keine verlässliche Information. Soll ich dich mit unserem Team verbinden?";
const ASK_WHEN =
  "Gern! An welchem Tag und zu welcher Tageszeit passt es dir am besten? Zum Beispiel „morgen Nachmittag“ oder „Freitag um 17 Uhr“.";

/** Antwort auf mehrere Wissensfragen in einer Nachricht. */
function combinedInformation(results: { data: Record<string, unknown> }[], ctx: ModelContext, wantsBooking: boolean): ModelResponse {
  const parts = results
    .map((r) => ({ topic: String(r.data.topic ?? ""), content: typeof r.data.error === "string" ? "" : String(r.data.content ?? "").trim() }))
    .filter((p) => p.content);
  if (parts.length === 0) return { type: "text", text: UNKNOWN, awaiting: "handoff_offer" };
  const body = parts.map((p) => `${TOPIC_TITLES[p.topic as Topic] ?? "Info"}:\n${p.content}`).join("\n\n");
  const missing = results.length - parts.length;
  const note = missing > 0 ? "\n\nZu einem Teil deiner Frage habe ich leider keine verlässliche Information." : "";
  if (wantsBooking && ctx.availableTools.includes("get_available_slots")) {
    return { type: "text", text: `${body}${note}\n\n${ASK_WHEN}`, awaiting: "booking_when", bookingService: ctx.state.bookingService ?? "probetraining" };
  }
  if (parts.some((p) => p.topic === "pricing") && ctx.availableTools.includes("get_membership_link")) {
    return { type: "text", text: `${body}${note}\n\nSoll ich dir den Link zur Online-Anmeldung schicken?`, awaiting: "membership_link_offer" };
  }
  return { type: "text", text: `${body}${note}\n\nKann ich dir sonst noch helfen?` };
}

const TOPIC_TITLES: Record<Topic, string> = {
  pricing: "Preise",
  opening_hours: "Öffnungszeiten",
  address: "Adresse & Anfahrt",
  what_to_bring: "Mitbringen",
  booking_rules: "Termine & Absagen",
  services: "Leistungen",
  handoff_rules: "Hinweise",
};

function afterTools(results: { name: string; data: Record<string, unknown> }[], ctx: ModelContext, userText: string): ModelResponse {
  const info = results.filter((r) => r.name === "get_business_information");
  const wantsBooking = BOOKING_RE.test(normalize(userText));
  if (info.length > 1 || (info.length === 1 && results.length === 1 && wantsBooking)) {
    return combinedInformation(info, ctx, wantsBooking);
  }
  const last = results[results.length - 1];
  const d = last.data;
  if (typeof d.error === "string") {
    return { type: "text", text: UNKNOWN, awaiting: "handoff_offer" };
  }
  switch (last.name) {
    case "get_business_information": {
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
        return { type: "text", text: "Laut unserem System ist deine Anmeldung bereits abgeschlossen. Kann ich dir sonst helfen?" };
      }
      return {
        type: "text",
        text: "Ich habe dir den Link zur Online-Anmeldung geschickt. Der Vertrag wird direkt beim Anbieter abgeschlossen – erst nach dem Abschluss dort ist die Anmeldung aktiv.",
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
      const text = lastUserText(messages);
      const results = toolResultsThisTurn(messages);
      if (results.length > 0) return afterTools(results, ctx, text);

      const t = normalize(text);
      const has = (tool: string) => ctx.availableTools.includes(tool);
      const awaiting = ctx.state.awaiting;
      const offers = ctx.state.offers ?? [];

      if (wantsHuman(t)) return call("handoff_to_staff", { reason: "Wunsch nach persönlichem Gespräch" });

      // Antworten auf die zuletzt gestellte Frage. Ein „ok“/„passt“ gilt nur als Ja zu genau dieser Frage.
      if (awaiting === "handoff_offer") {
        if (isAffirmative(t)) return call("handoff_to_staff", { reason: "Frage ohne verlässliche Information" });
        if (isNegative(t)) return { type: "text", text: "Alles klar. Kann ich dir sonst noch helfen?" };
      }
      if (awaiting === "membership_link_offer" && has("get_membership_link")) {
        if (isAffirmative(t)) return call("get_membership_link");
        if (isNegative(t)) return { type: "text", text: "Kein Problem. Melde dich gern, wenn du Fragen hast." };
      }
      if (awaiting === "booking_confirmation" && ctx.state.pendingSlotId && has("book_appointment")) {
        // „die 2 passt“ in der Bestätigung = anderer Termin, kein Ja
        const other = detectSlotChoice(t, offers);
        if (other && other !== ctx.state.pendingSlotId && has("select_slot")) return call("select_slot", { slot_id: other });
        if (isAffirmative(t)) return call("book_appointment", { slot_id: ctx.state.pendingSlotId });
        if (isNegative(t)) {
          return { type: "text", text: "Kein Problem, ich buche nichts. Möchtest du einen anderen Termin?", awaiting: "booking_when", bookingService: ctx.state.bookingService };
        }
      }
      if (awaiting === "slot_choice" && has("select_slot") && offers.length > 0) {
        const choice = detectSlotChoice(t, offers);
        if (choice) return call("select_slot", { slot_id: choice });
        // Nur ein Vorschlag: „passt“ beantwortet die Frage eindeutig
        if (offers.length === 1 && isAffirmative(t)) return call("select_slot", { slot_id: offers[0].slotId });
        if (isNegative(t)) {
          return { type: "text", text: "Kein Problem. An welchem anderen Tag oder zu welcher Tageszeit soll ich suchen?", awaiting: "booking_when", bookingService: ctx.state.bookingService };
        }
        const search = has("get_available_slots") ? slotSearch(text, ctx, ctx.state.bookingService ?? "probetraining") : undefined;
        if (search) return search;
        const topics = detectTopics(t, ctx.branch?.topics.map((x) => x.key));
        if (topics.length > 0) return callTopics(topics);
        // Nicht verstanden: Termine noch einmal kurz anbieten – nicht an das Team übergeben
        return reofferSlots(offers);
      }
      if (awaiting === "booking_when" && has("get_available_slots")) {
        const search = slotSearch(text, ctx, ctx.state.bookingService ?? "probetraining");
        if (search) return search;
      }

      // Neue Anliegen
      if (has("get_membership_status") && MEMBERSHIP_STATUS_RE.test(t)) return call("get_membership_status");
      const topics = detectTopics(t, ctx.branch?.topics.map((x) => x.key));
      if (BOOKING_RE.test(t) && has("get_available_slots")) {
        const service = detectService(t) ?? ctx.state.bookingService ?? "probetraining";
        const search = slotSearch(text, ctx, service);
        if (search) return search;
        // Buchungswunsch plus Frage („was kostet ein Probetraining und wann habt ihr Zeit?“): erst antworten
        const questions = topics.filter((x) => x !== "services");
        if (questions.length > 0) return callTopics(questions);
        return { type: "text", text: ASK_WHEN, awaiting: "booking_when", bookingService: service };
      }
      if (topics.length > 0) return callTopics(topics);
      if (isGreetingOnly(t)) return { type: "text", text: help(ctx) };
      if (/^(danke|vielen dank|dankeschön|merci|super danke)\b/u.test(t)) {
        return { type: "text", text: "Sehr gern! Melde dich, wenn du noch etwas brauchst." };
      }
      // Zustimmung ohne offene Frage ist kein Auftrag
      if (isAffirmative(t)) return { type: "text", text: "Alles klar! Kann ich dir sonst noch helfen?" };
      return { type: "text", text: UNKNOWN, awaiting: "handoff_offer" };
    },
  };
}
