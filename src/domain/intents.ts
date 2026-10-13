/**
 * Deterministische Erkennung von Absichten, die NICHT dem Modell überlassen werden:
 * Abmeldung, Zustimmung/Ablehnung auf Rückfragen des Servers, Gesundheitsthemen.
 * Bewusst konservativ: im Zweifel keine Erkennung.
 */

// JavaScript-\\b kennt keine Umlaute – daher Unicode-bewusste Wortgrenzen.
const WB = "(?:(?<=[\\p{L}\\p{N}])(?![\\p{L}\\p{N}])|(?<![\\p{L}\\p{N}])(?=[\\p{L}\\p{N}]))";

/** Ersetzt \\b in einem Muster durch Unicode-Wortgrenzen und setzt das u-Flag. */
export function u(pattern: RegExp | string): RegExp {
  const source = typeof pattern === "string" ? pattern : pattern.source;
  const flags = typeof pattern === "string" ? "" : pattern.flags.replace("u", "");
  return new RegExp(source.replaceAll("\\b", WB), `${flags}u`);
}

export function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[„“"'’`´]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const OPT_OUT_PATTERNS = [
  /\bkeine (weiteren |weitere )?(nachrichten|erinnerung(en)?|werbung|infos|informationen)\b/,
  /\b(nicht mehr|nie wieder) (anschreiben|schreiben|kontaktieren|benachrichtigen)\b/,
  /\bschreib(t)? mir nicht mehr\b/,
  /\b(abmelden|abbestellen|abmeldung)\b/,
  /\bopt[- ]?out\b/,
  /^(stop|stopp)\b[.!]?$/,
].map(u);

/** Ausdrücklicher Widerspruch gegen weitere (initiative) Nachrichten. */
export function isOptOut(text: string): boolean {
  const t = normalize(text);
  if (t.length > 300) return false;
  // „Mitgliedschaft abmelden“/„kündigen“ ist kein Nachrichten-Widerspruch
  if (u(/\b(mitgliedschaft|vertrag|kurs|termin)\b.*\b(abmelden|kündigen)\b/).test(t)) return false;
  return OPT_OUT_PATTERNS.some((p) => p.test(t));
}

const YES = u(/^(ja|jaa+|jo|jep|yes|ok|okay|okey|gern|gerne|klar|sicher|passt|bitte|ja bitte|ja gerne|ja gern|gerne doch|auf jeden fall|einverstanden|mach das|machen wir|super|perfekt|genau|stimmt|bestätigt?|ich bestätige)\b/);
const NO = u(/^(nein|nee|ne|no|nö|lieber nicht|nicht nötig|danke nein|nein danke|kein bedarf|abbrechen)\b/);

export function isAffirmative(text: string): boolean {
  const t = normalize(text).replace(/[.!,]+$/g, "");
  if (NO.test(t)) return false;
  return YES.test(t) && t.split(" ").length <= 8;
}

export function isNegative(text: string): boolean {
  const t = normalize(text).replace(/[.!,]+$/g, "");
  return NO.test(t) && t.split(" ").length <= 8;
}

// Auch Komposita („Rückenschmerzen“, „Knie-OP“) – daher Stämme ohne führende Wortgrenze.
const HEALTH = u(/(schmerz|verletz|bandscheib|operation|\bop\b|schwanger|medikament|diagnose|\barzt|ärzt|\bkrank|herzprobleme|herzerkrank|herzinfarkt|blutdruck|diabetes|asthma|\breha\b|physiothera|therapie|depression|essstörung|bandriss|kreuzband|arthrose|hernie|\bknie)/);

/** Mögliche Gesundheitsangaben (besondere Kategorie, Art. 9 DSGVO) im Freitext. */
export function mentionsHealth(text: string): boolean {
  return HEALTH.test(normalize(text));
}

const HANDOFF = u(/\b(mitarbeiter\w*|mensch(en)?|person|jemand(em)?|team|rückruf|zurückrufen|anrufen|persönlich|chef\w*|beschwer\w*|kündig\w*|vertragsänderung|lastschrift|rechnung|zahlung\w*)\b/);
const HANDOFF_VERB = u(/\b(sprech\w*|rede\w*|verbind\w*|weiterleit\w*|meld\w*|anruf\w*|rückruf\w*|kontakt\w*|übergeb\w*|beschwer\w*|kündig\w*|zahlung\w*|rechnung|lastschrift|vertragsänderung)\b/);

/** Wunsch nach einem Menschen bzw. Themen, die laut Regeln an das Team gehen. */
export function wantsHuman(text: string): boolean {
  const t = normalize(text);
  return HANDOFF.test(t) && HANDOFF_VERB.test(t);
}

export function isGreetingOnly(text: string): boolean {
  return /^(hallo|hi|hey|moin|servus|guten (morgen|tag|abend)|grüß dich|hallöchen)[!. ]*$/u.test(normalize(text));
}
