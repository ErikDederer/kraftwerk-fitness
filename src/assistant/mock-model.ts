import { parseDateHint } from "@/domain/date-hints";
import { isAffirmative, isGreetingOnly, isNegative, normalize, u, wantsHuman } from "@/domain/intents";
import { leadQuestion, looksLikeContact, missingLeadFields, type LeadField } from "@/domain/leads";
import { matchResourcesByText, parseDateRange } from "@/domain/stays";
import { demoGermanOnlyNote } from "@/domain/voice";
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
  ["area", u(/\b(kommt ihr (auch )?(nach|zu)|fahrt ihr (auch )?(nach|bis)|einzugsgebiet|umkreis|in welcher region)\b/)],
  ["process", u(/\b(ablauf|wie läuft|wie schnell|wie lange dauert)\b/)],
  ["emergency", u(/\b(notdienst|notfall|notfälle)\b/)],
  ["documents", u(/\b(unterlagen|dokumente|schufa|selbstauskunft)\b/)],
  ["test_drive", u(/\b(probefahrt\w*|probe fahren)\b/)],
  ["financing", u(/\b(finanzier\w*|leasing|ratenzahlung|inzahlung\w*)\b/)],
];

/** Wunsch, etwas aufzunehmen bzw. zu beauftragen (Lead-Modell). */
const LEAD_RE = u(/\b(anfrage\w*|anfragen|angebot\w*|kostenvoranschlag|auftrag|beauftragen|besichtig\w*|vor ort|vorbeikommen|vorbeischauen|termin\w*|interesse|interessiere)\b/);
/** Nur der Wunsch ohne Inhalt („Ich bräuchte ein Angebot.“) – dann zuerst fragen, worum es geht. */
const LEAD_GENERIC_RE = u(/^(hallo[,!]? )?(ich )?(möchte|hätte|bräuchte|brauche|will|wollte|würde)?( gern| gerne| bitte)?( eine?n?)? ?(anfrage|angebot|kostenvoranschlag|termin|beratung)( stellen| haben| machen| vereinbaren| anfragen)?[.! ]*$/);

const BOOKING_RE = u(
  /\b(buchen|buchung|termin\w*|probetraining|probe\w*|ausprobieren|vorbeikommen|beratung|personal ?training|einweisung|reservier\w*|tisch|plätze|platz|frei)\b/,
);
/** Wunsch nach Aufenthalt oder Miete (Stay-Modell). */
const STAY_RE = u(/\b(frei|freie[snr]?|verfügbar\w*|zimmer\w*|doppelzimmer|einzelzimmer|übernacht\w*|nacht|nächte|miete\w*|mieten|ausleihen|leihen|buchen|buchung|reservier\w*|wohnung|stellplatz\w*|unterkunft|brauche|bräuchte)\b/);
const ASK_STAY_WHEN = "Gern! Für welchen Zeitraum? Zum Beispiel „vom 12. bis 14. November“ oder „Freitag bis Sonntag“.";
/** Eigene Buchung absagen, verschieben oder nachsehen. Reine Regelfragen („Bis wann kann ich absagen?“) bleiben Wissensfragen. */
const CANCEL_RE = u(/\b(absagen|absage|sage? .{0,30}\bab|stornier\w*|storno|canceln?|kann .{0,25}nicht kommen|schaffe es (doch |leider )?nicht)\b/);
const RESCHEDULE_RE = u(/\b(verschieb\w*|verleg\w*|umbuch\w*|anderen termin|andere uhrzeit|später kommen|früher kommen)\b/);
const MY_BOOKING_RE = u(/\b(wann (ist|war|habe ich) (mein|meine|unser|unsere)\w* (termin|buchung|reservierung|tisch)|habe ich (einen|eine) (termin|buchung|reservierung))\b/);
const RULE_QUESTION_RE = u(/\b(bis wann|wie lange vorher|wie kurzfristig|kostet|kosten|gebühr\w*|regeln|bedingung\w*|frist\w*)\b/);

/** Absicht zur eigenen Buchung aus der Nachricht (undefined = keine). */
export function detectBookingIntent(t: string): "cancel" | "reschedule" | "info" | undefined {
  if (RULE_QUESTION_RE.test(t)) return undefined;
  if (RESCHEDULE_RE.test(t)) return "reschedule";
  if (CANCEL_RE.test(t)) return "cancel";
  if (MY_BOOKING_RE.test(t)) return "info";
  return undefined;
}

const MEMBERSHIP_STATUS_RE = u(/\b(status|bin ich (schon )?mitglied|anmeldung (ist )?(durch|abgeschlossen|fertig)|hat (es|das) geklappt)\b/);

/**
 * Leistung aus der Nachricht: zuerst über Namen der Leistungen des Betriebs (Paket/Tabelle services),
 * dann über bekannte Synonyme – nur wenn der Betrieb diese Leistung anbietet.
 */
export function detectService(t: string, services?: { code: string; name: string }[]): ServiceCode | undefined {
  const offered = (code: string) => !services || services.some((s) => s.code === code);
  if (services) {
    for (const s of services) {
      const words = normalize(s.name).split(/[\s-]+/).filter((w) => w.length >= 4);
      if (words.some((w) => t.includes(w))) return s.code;
    }
  }
  if (u(/\bpersonal ?training\b/).test(t) && offered("personal_training")) return "personal_training";
  if (u(/\b(beratung|trainingsplan)\b/).test(t) && offered("trainingsberatung")) return "trainingsberatung";
  if (u(/\b(probetraining|probe\w*|ausprobieren|einweisung)\b/).test(t) && offered("probetraining")) return "probetraining";
  return undefined;
}

const NUMBER_WORDS: Record<string, number> = {
  eine: 1, einen: 1, zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, elf: 11, zwölf: 12,
};
const TOGETHER: Record<string, number> = { zweit: 2, dritt: 3, viert: 4, fünft: 5, sechst: 6, siebt: 7, acht: 8 };

/** Personenzahl: „für 4“, „4 Personen“, „Tisch für vier“, „zu zweit“. Uhrzeiten („für 4 Uhr“) zählen nicht. */
export function detectPartySize(text: string): number | undefined {
  const t = normalize(text);
  const num = (w: string) => (/^\d{1,2}$/.test(w) ? Number(w) : NUMBER_WORDS[w]);
  const together = /\bzu (zweit|dritt|viert|fünft|sechst|siebt|acht)\b/u.exec(t);
  if (together) return TOGETHER[together[1]];
  const counted = /\b(\d{1,2}|zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn|elf|zwölf)\s+(personen|person|leute|gäste|erwachsene|pers)\b/u.exec(t);
  if (counted) return num(counted[1]);
  const forN = /\bfür\s+(\d{1,2}|zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn|elf|zwölf)\b(?!\s*(uhr|h\b|:))/u.exec(t);
  if (forN) return num(forN[1]);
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
function reofferSlots(offers: { label: string; resourceName: string; stay?: unknown }[]): ModelResponse {
  if (offers.some((o) => o.stay)) {
    const list = offers.map((o, i) => `${i + 1}. ${o.resourceName}`).join("\n");
    return { type: "text", text: `Was darf es sein? Antworte einfach mit der Nummer:\n${list}`, awaiting: "slot_choice" };
  }
  const lines = offers.map((o, i) => `${i + 1}. ${o.label} bei ${o.resourceName}`).join("\n");
  const numbers = offers.length === 1 ? "1" : `${offers.slice(0, -1).map((_, i) => i + 1).join(", ")} oder ${offers.length}`;
  return {
    type: "text",
    text: `Welchen Termin meinst du? Antworte einfach mit ${numbers}:\n${lines}`,
    awaiting: "slot_choice",
  };
}

/** Alle Wissensthemen, die in der Nachricht vorkommen (Reihenfolge wie im Text). */
export function detectTopics(t: string, known?: readonly { key: string; title?: string }[]): Topic[] {
  const found: { topic: Topic; index: number }[] = [];
  const keys = known?.map((k) => k.key);
  for (const [topic, re] of TOPIC_PATTERNS) {
    if (keys && !keys.includes(topic)) continue;
    const m = re.exec(t);
    if (m) found.push({ topic, index: m.index });
  }
  // Themen aus dem Branchenpaket ohne eigenes Muster: über ein Wort ihres Titels („Notdienst“, „Probefahrt“)
  for (const k of known ?? []) {
    if (!k.title || k.key === "handoff_rules" || found.some((f) => f.topic === k.key)) continue;
    // Wörter wie „Termin“ im Titel („Ohne Termin“) sind kein Thema, sondern ein Buchungswunsch
    for (const w of normalize(k.title).split(/[^\p{L}]+/u).filter((x) => x.length >= 6 && !BOOKING_RE.test(x))) {
      const index = t.indexOf(w);
      if (index !== -1) {
        found.push({ topic: k.key, index });
        break;
      }
    }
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
  return { type: "tool_calls", calls: topics.slice(0, 3).map((topic) => toolCall("get_info", { topic })) };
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
/** Erste Leistung des Betriebs (Paket-Reihenfolge); ohne Paketdaten der Fitness-Standard des Prototyps. */
function defaultService(ctx: ModelContext): ServiceCode {
  return ctx.branch?.services?.[0]?.code ?? "probetraining";
}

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
  if (wantsBooking && ctx.availableTools.includes("find_availability")) {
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
  const info = results.filter((r) => r.name === "get_info");
  const wantsBooking = BOOKING_RE.test(normalize(userText));
  if (info.length > 1 || (info.length === 1 && results.length === 1 && wantsBooking)) {
    return combinedInformation(info, ctx, wantsBooking);
  }
  const last = results[results.length - 1];
  const d = last.data;
  if (last.name === "create_inquiry" && Array.isArray(d.missing) && d.missing.length > 0) {
    // Der Server kennt Name/Telefon evtl. schon – gefragt wird nur, was wirklich fehlt
    const first = d.missing[0] as { key: string; label: string };
    return { type: "text", text: leadQuestion({ ...first, required: true }), awaiting: "lead_field", lead: { fields: {}, asking: first.key } };
  }
  // Wissensfrage plus Buchungslink in einem Schritt: Antwort aus dem Wissen, der Link kam als eigene Nachricht
  if (last.name === "get_booking_link" && d.status === "sent" && info.length > 0) {
    const parts = info.map((r) => String(r.data.content ?? "").trim()).filter(Boolean);
    if (parts.length) return { type: "text", text: `${parts.join("\n\n")}\n\nDen Link zur Online-Buchung habe ich dir geschickt – dort siehst du alle freien Zeiten.` };
  }
  if (last.name === "find_stay" && typeof d.error === "string") {
    // Verständliche Gründe (Vergangenheit, Reihenfolge, zu lang) direkt nennen; zu große Gruppen übernimmt das Team
    if (d.max_party !== undefined) return { type: "text", text: `${d.error}. Soll ich dich mit unserem Team verbinden?`, awaiting: "handoff_offer" };
    if (/nicht online buchbar/.test(d.error)) return { type: "text", text: UNKNOWN, awaiting: "handoff_offer" };
    return { type: "text", text: `${d.error}. Magst du mir den Zeitraum noch einmal nennen?`, awaiting: "booking_when", bookingService: ctx.state.bookingService };
  }
  if (typeof d.error === "string") {
    return { type: "text", text: UNKNOWN, awaiting: "handoff_offer" };
  }
  switch (last.name) {
    case "get_my_bookings": {
      const list = (d.bookings as { booking_ref: string; label: string; service: string; resource: string }[] | undefined) ?? [];
      const v = ctx.branch?.vocabulary;
      const intent = d.intent === "cancel" || d.intent === "reschedule" ? d.intent : "info";
      const line = (b: { label: string; service: string; resource: string }) => `${b.service}, ${b.label}${b.resource ? ` (${b.resource})` : ""}`;
      if (list.length === 0) {
        const offer = ctx.availableTools.includes("find_availability") || ctx.availableTools.includes("find_stay");
        return {
          type: "text",
          text: `Ich finde bei uns gerade keine kommende ${v?.booking ?? "Buchung"} von dir.${offer ? ` Möchtest du neu ${v?.booking_verb ?? "buchen"}?` : ""}`,
          dropBookingIntent: true,
        };
      }
      if (intent === "info") {
        return { type: "text", text: `Das habe ich für dich gefunden:\n${list.map((b) => `• ${line(b)}`).join("\n")}\n\nKann ich dir sonst noch helfen?`, dropBookingIntent: true };
      }
      // Genau eine Buchung: direkt vormerken – die Rückfrage folgt im nächsten Schritt
      if (list.length === 1) return call("select_booking", { booking_ref: list[0].booking_ref, intent });
      const verb = intent === "cancel" ? "absagen" : "verschieben";
      return {
        type: "text",
        text: `Welche möchtest du ${verb}? Antworte einfach mit der Nummer:\n${list.map((b, i) => `${i + 1}. ${line(b)}`).join("\n")}`,
        awaiting: "booking_choice",
      };
    }
    case "select_booking": {
      const what = `${String(d.service)}, ${String(d.label)}${d.resource ? ` (${String(d.resource)})` : ""}`;
      if (d.intent === "cancel") {
        return { type: "text", text: `Soll ich das wirklich absagen?\n• ${what}\n\n(Ja/Nein)`, awaiting: "cancel_confirmation" };
      }
      return {
        type: "text",
        text: `Gern, ich verschiebe: ${what}.\n\n${d.stay ? "Auf welchen Zeitraum?" : "Auf wann? Zum Beispiel „Freitag Nachmittag“ oder „morgen um 17 Uhr“."} Bis der neue Termin steht, bleibt der alte bestehen.`,
        awaiting: "booking_when",
      };
    }
    case "cancel_booking": {
      if (d.status === "cancelled") {
        const again = ctx.availableTools.includes("find_availability") || ctx.availableTools.includes("find_stay");
        return { type: "text", text: `Erledigt – ${String(d.service)}, ${String(d.label)}, ist abgesagt.${again ? " Möchtest du gleich etwas Neues ausmachen?" : ""}` };
      }
      if (d.status === "started") {
        return { type: "text", text: "Das hat schon begonnen und lässt sich hier nicht mehr absagen. Soll ich dich mit unserem Team verbinden?", awaiting: "handoff_offer" };
      }
      return { type: "text", text: "Das hat leider nicht geklappt. Soll ich dich mit unserem Team verbinden?", awaiting: "handoff_offer" };
    }
    case "join_waitlist": {
      if (d.status === "joined" || d.status === "already") {
        return {
          type: "text",
          text: `${d.status === "already" ? "Du stehst dafür schon auf der Warteliste" : "Erledigt – du stehst auf der Warteliste"}: ${String(d.service)}, ${String(d.period)}. Sobald etwas frei wird, melde ich mich einmal hier im Chat; der Platz ist dann ${String(d.hold_hours)} Stunden für dich reserviert.`,
        };
      }
      if (d.status === "limit") {
        return { type: "text", text: "Du stehst schon für drei Zeiträume auf der Warteliste – mehr geht online nicht. Soll ich dich mit unserem Team verbinden?", awaiting: "handoff_offer" };
      }
      return { type: "text", text: "Das hat leider nicht geklappt. Soll ich dich mit unserem Team verbinden?", awaiting: "handoff_offer" };
    }
    case "find_stay": {
      const options = (d.options as { slot_id: string; resource: string }[] | undefined) ?? [];
      const party = Number(d.party_size ?? 1);
      const who = party > 1 ? ` für ${party} Personen` : "";
      if (options.length === 0) {
        return {
          type: "text",
          text: `Für ${String(d.period)}${who} ist leider nichts mehr frei. Magst du einen anderen Zeitraum nennen?`,
          awaiting: "booking_when",
          bookingService: ctx.state.bookingService,
        };
      }
      if (options.length === 1) {
        return { type: "text", text: `Für ${String(d.period)}${who} ist frei: ${options[0].resource}.\n\nSoll ich das für dich vormerken?`, awaiting: "slot_choice" };
      }
      const lines = options.map((o, i) => `${i + 1}. ${o.resource}`).join("\n");
      return { type: "text", text: `Für ${String(d.period)}${who} ist frei:\n${lines}\n\nWas darf es sein? Antworte einfach mit der Nummer.`, awaiting: "slot_choice" };
    }
    case "get_info": {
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
    case "find_availability": {
      const slots = (d.slots as { slot_id: string; label: string; resource: string }[] | undefined) ?? [];
      if (slots.length === 0 && d.waitlist_possible && ctx.availableTools.includes("join_waitlist")) {
        return {
          type: "text",
          text: `Für diesen Zeitraum habe ich leider keinen freien Termin gefunden. Soll ich dich auf die Warteliste setzen (${String(d.period)})? Dann melde ich mich einmal, sobald etwas frei wird. Oder nenn mir einfach einen anderen Tag oder eine andere Tageszeit.`,
          awaiting: "waitlist_offer",
          bookingService: ctx.state.bookingService,
        };
      }
      if (slots.length === 0) {
        return {
          type: "text",
          text: "Für diesen Zeitraum habe ich leider keinen freien Termin gefunden. Magst du einen anderen Tag oder eine andere Tageszeit nennen?",
          awaiting: "booking_when",
          bookingService: ctx.state.bookingService,
        };
      }
      const lines = slots.map((s, i) => `${i + 1}. ${s.label} · ${s.resource}`).join("\n");
      const party = Number((d.searched as { party_size?: number } | undefined)?.party_size ?? 1);
      return {
        type: "text",
        text: `Ich habe folgende freie Zeiten gefunden (${String(d.service)}${party > 1 ? `, ${party} Personen` : ""}):\n${lines}\n\nWelche passt dir? Antworte einfach mit der Nummer.`,
        awaiting: "slot_choice",
      };
    }
    case "select_slot":
      if (d.stay) {
        return {
          type: "text",
          text: `Zur Bestätigung:\n• ${String(d.resource)}\n• ${String(d.label)}${Number(d.party_size ?? 1) > 1 ? `\n• ${String(d.party_size)} Personen` : ""}\n\nSoll ich das verbindlich ${ctx.branch?.vocabulary.booking_verb ?? "buchen"}? (Ja/Nein)`,
          awaiting: "booking_confirmation",
        };
      }
      return {
        type: "text",
        text: `Zur Bestätigung:\n• ${String(d.service)} (${String(d.duration_minutes)} Min.)\n• ${String(d.label)}\n• ${String(d.resource)}${Number(d.party_size ?? 1) > 1 ? `\n• ${String(d.party_size)} Personen` : ""}\n\nSoll ich das verbindlich ${ctx.branch?.vocabulary.booking_verb ?? "buchen"}? (Ja/Nein)`,
        awaiting: "booking_confirmation",
      };
    case "create_booking":
      if (typeof d.rescheduled_from === "string" && (d.status === "booked" || d.status === "already_booked")) {
        const neu = d.stay ? `${String(d.resource)}, ${String(d.label)}` : `${String(d.service)} am ${String(d.label)} (${String(d.resource)})`;
        return d.old_booking_cancelled
          ? { type: "text", text: `Erledigt – verschoben auf: ${neu}. Der bisherige Termin (${d.rescheduled_from}) ist abgesagt. Wir freuen uns auf dich!` }
          : { type: "text", text: `Der neue Termin steht: ${neu}. Den bisherigen (${d.rescheduled_from}) konnte ich nicht absagen – soll ich dich dafür mit unserem Team verbinden?`, awaiting: "handoff_offer" };
      }
      if (d.stay && (d.status === "booked" || d.status === "already_booked")) {
        return { type: "text", text: `Erledigt – ${String(d.resource)}, ${String(d.label)}, ist bestätigt. Wir freuen uns auf dich!` };
      }
      if (d.stay && d.status === "conflict") {
        return { type: "text", text: "Das wurde leider gerade vergeben. Für welchen anderen Zeitraum soll ich schauen?", awaiting: "booking_when", bookingService: ctx.state.bookingService };
      }
      if (d.status === "booked" && d.deposit) {
        const dep = d.deposit as { amount: string; until: string };
        return {
          type: "text",
          text: `${String(d.service)} am ${String(d.label)} (${String(d.resource)}) ist für dich reserviert. Fest gebucht ist der Termin, sobald die Anzahlung von ${dep.amount} bis ${dep.until} eingegangen ist – den Link habe ich dir gerade geschickt.`,
        };
      }
      if (d.status === "booked" || d.status === "already_booked") {
        return {
          type: "text",
          text: `Erledigt – ${String(d.service)} am ${String(d.label)} (${String(d.resource)}${Number(d.party_size ?? 1) > 1 ? `, ${String(d.party_size)} Personen` : ""}) ist bestätigt. Wir freuen uns auf dich!`,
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
    case "create_inquiry": {
      const v = ctx.branch?.vocabulary;
      if (d.status === "created") {
        const lines = ((d.summary as { label: string; value: string }[] | undefined) ?? []).map((l) => `• ${l.label}: ${l.value}`).join("\n");
        return {
          type: "text",
          text: `Danke! Ich habe deine ${v?.booking ?? "Anfrage"} an unser Team weitergegeben:\n${lines}\n\nWir melden uns so schnell wie möglich bei dir. Kann ich dir sonst noch helfen?`,
          lead: null,
        };
      }
      return { type: "text", text: "Das hat leider nicht geklappt. Soll ich dich mit unserem Team verbinden?", awaiting: "handoff_offer", lead: null };
    }
    case "get_booking_link":
      return {
        type: "text",
        text: `Ich habe dir den Link zur Online-Buchung geschickt. Dort siehst du alle freien Zeiten und kannst direkt ${ctx.branch?.vocabulary.booking_verb ?? "buchen"}. Kann ich dir sonst noch helfen?`,
      };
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
  const hint = parseDateHint(text, ctx.today, /(\d{2}:\d{2})$/.exec(ctx.nowLabel)?.[1]);
  if (!hint) return undefined;
  const resource = ctx.resourceNames.find((n) => normalize(text).includes(normalize(n.split(" ")[0])));
  const party = detectPartySize(text) ?? ctx.state.bookingParty;
  return call("find_availability", {
    service,
    ...(party && party > 1 ? { party_size: party } : {}),
    date_from: hint.dateFrom,
    date_to: hint.dateTo,
    time_of_day: hint.timeOfDay,
    ...(hint.around ? { around: hint.around } : {}),
    ...(resource ? { resource_name: resource } : {}),
  });
}

/** Stay-Modell: Zeitraum aus der Nachricht → freie Einheiten suchen; nur ein Datum → nach dem Ende fragen. */
function staySearch(text: string, ctx: ModelContext): ModelResponse | undefined {
  const range = parseDateRange(text, ctx.today);
  if (!range) return undefined;
  const party = detectPartySize(text) ?? ctx.state.bookingParty;
  // Tagesmiete: ein einzelner Tag genügt („morgen ein E-Bike“); Übernachtung braucht An- und Abreise
  const to = range.to ?? (ctx.branch?.dayRental ? range.from : undefined);
  if (!to || (!ctx.branch?.dayRental && to === range.from)) {
    return { type: "text", text: "Und bis wann? Nenn mir bitte An- und Abreise, zum Beispiel „vom 12. bis 14.“.", awaiting: "booking_when", bookingParty: party };
  }
  const wanted = matchResourcesByText(ctx.resourceNames.map((name) => ({ name })), normalize(text));
  return call("find_stay", {
    date_from: range.from,
    date_to: to,
    ...(party && party > 1 ? { party_size: party } : {}),
    // ein unterscheidendes Wort genügt dem Server („doppel“, „transporter“)
    ...(wanted.length && wanted.length < ctx.resourceNames.length ? { resource_name: normalize(text).slice(0, 60) } : {}),
  });
}

/** Nächste Rückfrage einer Anfrage – oder, wenn alles da ist, die Anfrage aufnehmen. */
function continueLead(ctx: ModelContext, fields: Record<string, string>, intro = ""): ModelResponse {
  const spec: LeadField[] = ctx.branch?.leadFields ?? [];
  // Was der Kanal schon kennt (WhatsApp: Name und Telefonnummer), wird nicht erfragt – der Server ergänzt es
  const missing = missingLeadFields(fields, spec).filter((f) => !(f.key === "contact" && ctx.known?.phone) && !(f.key === "name" && ctx.known?.name));
  if (missing.length === 0) return call("create_inquiry", { fields });
  return { type: "text", text: `${intro}${leadQuestion(missing[0])}`, awaiting: "lead_field", lead: { fields, asking: missing[0].key } };
}

/** Neues Anliegen in einem Betrieb ohne Kalender: als Anfrage aufnehmen. */
function startLead(text: string, t: string, ctx: ModelContext): ModelResponse {
  const spec: LeadField[] = ctx.branch?.leadFields ?? [];
  const fields = { ...(ctx.state.lead?.fields ?? {}) };
  const hasTopic = spec.some((f) => f.key === "topic");
  // Die Nachricht selbst ist das Anliegen – außer sie nennt nur den Wunsch („Ich bräuchte ein Angebot.“)
  if (hasTopic && !fields.topic && !LEAD_GENERIC_RE.test(t)) fields.topic = text.trim().slice(0, 500);
  const v = ctx.branch?.vocabulary;
  const intro = fields.topic
    ? `Das gebe ich gern an unser Team weiter – dafür brauche ich nur kurz ein paar Angaben. `
    : `Gern nehme ich deine ${v?.booking ?? "Anfrage"} auf. `;
  return continueLead(ctx, fields, intro);
}

/** Antwort auf die zuletzt gestellte Rückfrage einer Anfrage. */
function answerLeadField(text: string, t: string, ctx: ModelContext): ModelResponse | undefined {
  const draft = ctx.state.lead!;
  const spec: LeadField[] = ctx.branch?.leadFields ?? [];
  const field = spec.find((f) => f.key === draft.asking);
  if (!field) return undefined;
  if (isNegative(t) || /^(abbrechen|vergiss es|doch nicht|egal)\b/u.test(t)) {
    return { type: "text", text: "Alles klar, ich nehme nichts auf. Kann ich dir sonst noch helfen?", lead: null };
  }
  // Zwischenfrage aus dem Wissen („Was kostet das eigentlich?“): beantworten, die Anfrage bleibt gemerkt
  if (/\?\s*$/.test(text) && field.key !== "topic") {
    const topics = detectTopics(t, ctx.branch?.topics);
    if (topics.length > 0) return callTopics(topics);
  }
  if (field.key === "contact" && !looksLikeContact(text)) {
    return {
      type: "text",
      text: `Das sieht nicht nach einer Telefonnummer oder E-Mail-Adresse aus. ${leadQuestion(field)}`,
      awaiting: "lead_field",
      lead: { fields: draft.fields, asking: field.key },
    };
  }
  const value = field.key === "name" ? text.replace(/^\s*(ich heiße|ich bin|mein name ist|hier ist|name:?)\s+/iu, "").replace(/[.!]+$/, "") : text;
  return continueLead(ctx, { ...draft.fields, [field.key]: value.trim().slice(0, 500) }, field.key === "name" ? `Danke, ${value.trim().split(" ")[0]}! ` : "");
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
      // Das Demo-Modell versteht inhaltlich nur Deutsch – das sagt es ehrlich in der Sprache der Kundin
      if (ctx.language && ctx.language !== "de") {
        return { type: "text", text: demoGermanOnlyNote(ctx.language), awaiting: "handoff_offer" };
      }
      if (awaiting === "membership_link_offer" && has("get_membership_link")) {
        if (isAffirmative(t)) return call("get_membership_link");
        if (isNegative(t)) return { type: "text", text: "Kein Problem. Melde dich gern, wenn du Fragen hast." };
      }
      if (awaiting === "booking_confirmation" && ctx.state.pendingSlotId && has("create_booking")) {
        // „die 2 passt“ in der Bestätigung = anderer Termin, kein Ja
        const other = detectSlotChoice(t, offers);
        if (other && other !== ctx.state.pendingSlotId && has("select_slot")) return call("select_slot", { slot_id: other });
        if (isAffirmative(t)) return call("create_booking", { slot_id: ctx.state.pendingSlotId });
        if (isNegative(t)) {
          return { type: "text", text: "Kein Problem, ich buche nichts. Möchtest du einen anderen Termin?", awaiting: "booking_when", bookingService: ctx.state.bookingService };
        }
      }
      const mine = ctx.state.myBookings ?? [];
      if (awaiting === "cancel_confirmation" && ctx.state.pendingBookingRef && has("cancel_booking")) {
        if (isAffirmative(t)) return call("cancel_booking", { booking_ref: ctx.state.pendingBookingRef });
        if (isNegative(t)) return { type: "text", text: "Alles klar, es bleibt alles wie gebucht. Kann ich dir sonst noch helfen?", dropBookingIntent: true };
      }
      if (awaiting === "booking_choice" && has("select_booking") && mine.length > 0) {
        const choice = detectSlotChoice(t, mine.map((b) => ({ slotId: b.ref, label: b.label })));
        const intent = detectBookingIntent(t) ?? ctx.state.bookingIntent;
        if (choice && (intent === "cancel" || intent === "reschedule")) return call("select_booking", { booking_ref: choice, intent });
        if (isNegative(t)) return { type: "text", text: "Alles klar, es bleibt alles wie gebucht. Kann ich dir sonst noch helfen?", dropBookingIntent: true };
      }
      if (awaiting === "slot_choice" && has("select_slot") && offers.length > 0) {
        const choice = detectSlotChoice(t, offers);
        if (choice) return call("select_slot", { slot_id: choice });
        // Nur ein Vorschlag: „passt“ beantwortet die Frage eindeutig
        if (offers.length === 1 && isAffirmative(t)) return call("select_slot", { slot_id: offers[0].slotId });
        if (isNegative(t)) {
          return { type: "text", text: "Kein Problem. An welchem anderen Tag oder zu welcher Tageszeit soll ich suchen?", awaiting: "booking_when", bookingService: ctx.state.bookingService };
        }
        // „das Doppelzimmer“ / „den Transporter“: Wahl über den Namen der Einheit
        const named = matchResourcesByText(offers.map((o) => ({ name: o.resourceName, slotId: o.slotId })), t);
        if (named.length === 1) return call("select_slot", { slot_id: named[0].slotId });
        const search = has("find_availability") ? slotSearch(text, ctx, ctx.state.bookingService ?? defaultService(ctx)) : has("find_stay") ? staySearch(text, ctx) : undefined;
        if (search) return search;
        const topics = detectTopics(t, ctx.branch?.topics);
        if (topics.length > 0) return callTopics(topics);
        // Nicht verstanden: Termine noch einmal kurz anbieten – nicht an das Team übergeben
        return reofferSlots(offers);
      }
      if (awaiting === "lead_field" && has("create_inquiry") && ctx.state.lead?.asking) {
        const answered = answerLeadField(text, t, ctx);
        if (answered) return answered;
      }
      if (awaiting === "booking_when" && has("find_stay")) {
        const search = staySearch(text, ctx);
        if (search) return search;
      }
      if (awaiting === "waitlist_offer" && has("join_waitlist")) {
        if (isAffirmative(t)) return call("join_waitlist");
        if (isNegative(t)) return { type: "text", text: "Kein Problem. Sag einfach Bescheid, wenn ich an einem anderen Tag schauen soll.", awaiting: "booking_when", bookingService: ctx.state.bookingService };
      }
      if ((awaiting === "booking_when" || awaiting === "waitlist_offer") && has("find_availability")) {
        const search = slotSearch(text, ctx, ctx.state.bookingService ?? defaultService(ctx));
        if (search) return search;
        const party = detectPartySize(text);
        if (party) return { type: "text", text: ASK_WHEN, awaiting: "booking_when", bookingService: ctx.state.bookingService, bookingParty: party };
      }

      // Eigene Buchung absagen, verschieben oder nachsehen – vor allen neuen Buchungswünschen
      if (has("get_my_bookings")) {
        const intent = detectBookingIntent(t);
        if (intent) return call("get_my_bookings", { intent });
      }

      // Neue Anliegen
      if (has("get_membership_status") && MEMBERSHIP_STATUS_RE.test(t)) return call("get_membership_status");
      const topics = detectTopics(t, ctx.branch?.topics);
      // Betrieb mit eigener Buchungssoftware: Link schicken statt selbst Zeiten zu suchen
      if (BOOKING_RE.test(t) && has("get_booking_link")) {
        const questions = topics.filter((x) => x !== "services");
        return questions.length > 0
          ? { type: "tool_calls", calls: [...questions.slice(0, 2).map((topic) => toolCall("get_info", { topic })), toolCall("get_booking_link")] }
          : call("get_booking_link");
      }
      // Betrieb ohne Kalender: reine Wissensfragen beantworten, alles andere als Anfrage aufnehmen
      if (has("create_inquiry")) {
        const explicit = LEAD_RE.test(t);
        if (topics.length > 0 && !explicit) return callTopics(topics);
        const smallTalk = isGreetingOnly(t) || isAffirmative(t) || isNegative(t) || /^(danke|vielen dank|dankeschön|merci|super danke)\b/u.test(t);
        if (!smallTalk && (explicit || t.length >= 12 || ctx.state.lead)) return startLead(text, t, ctx);
      }
      // Aufenthalt/Miete: Zeitraum suchen; reine Wissensfragen („Habt ihr am 24. geöffnet?“) bleiben Wissensfragen
      if (has("find_stay") && (STAY_RE.test(t) || (topics.length === 0 && parseDateRange(text, ctx.today)))) {
        const search = staySearch(text, ctx);
        if (search) return search;
        const questions = topics.filter((x) => x !== "services");
        if (questions.length > 0) return callTopics(questions);
        if (STAY_RE.test(t) && !isGreetingOnly(t)) return { type: "text", text: ASK_STAY_WHEN, awaiting: "booking_when", bookingParty: detectPartySize(text) };
      }
      if (BOOKING_RE.test(t) && has("find_availability")) {
        const service = detectService(t, ctx.branch?.services) ?? ctx.state.bookingService ?? defaultService(ctx);
        const search = slotSearch(text, ctx, service);
        if (search) return search;
        // Buchungswunsch plus Frage („was kostet das und wann habt ihr Zeit?“): erst antworten
        const questions = topics.filter((x) => x !== "services");
        if (questions.length > 0) return callTopics(questions);
        return { type: "text", text: ASK_WHEN, awaiting: "booking_when", bookingService: service, bookingParty: detectPartySize(text) };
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
