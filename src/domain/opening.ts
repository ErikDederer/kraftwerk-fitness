import type { Language } from "@/domain/language";
import { addDaysYmd, berlinHm, berlinToUtc, berlinYmd, formatBerlin, isoWeekday, type Ymd } from "@/lib/time";

/**
 * Öffnungszeiten, gesetzliche Feiertage je Bundesland und Betriebsferien – rein rechnerisch, ohne Datenbank.
 * Daraus entsteht die ehrliche Auskunft „jetzt geöffnet“ bzw. „wieder da ab …“.
 */
export const FEDERAL_STATES = {
  BW: "Baden-Württemberg",
  BY: "Bayern",
  BE: "Berlin",
  BB: "Brandenburg",
  HB: "Bremen",
  HH: "Hamburg",
  HE: "Hessen",
  MV: "Mecklenburg-Vorpommern",
  NI: "Niedersachsen",
  NW: "Nordrhein-Westfalen",
  RP: "Rheinland-Pfalz",
  SL: "Saarland",
  SN: "Sachsen",
  ST: "Sachsen-Anhalt",
  SH: "Schleswig-Holstein",
  TH: "Thüringen",
} as const;
export type FederalState = keyof typeof FEDERAL_STATES;

export type OpeningRule = { weekday: number; opens: string; closes: string };
export type Closure = { from: Ymd; to: Ymd; label: string };
export type OpeningSetup = { rules: OpeningRule[]; closures: Closure[]; state: string | null; closedOnHolidays: boolean };

const pad = (n: number) => String(n).padStart(2, "0");
const ymdOf = (year: number, month: number, day: number): Ymd => `${year}-${pad(month)}-${pad(day)}` as Ymd;

/** Ostersonntag (Gauß/Butcher). */
export function easterSunday(year: number): Ymd {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return ymdOf(year, month, day);
}

const IN = (...states: FederalState[]) => (s: string | null) => s !== null && (states as string[]).includes(s);

/**
 * Gesetzliche Feiertage eines Jahres. Ohne Bundesland nur die bundesweiten.
 * Nicht enthalten: Feiertage einzelner Gemeinden (z. B. Mariä Himmelfahrt in Teilen Bayerns, Fronleichnam in Teilen
 * Sachsens und Thüringens, Augsburger Friedensfest) – dafür gibt es „Geschlossene Tage“.
 */
export function holidaysOf(year: number, state: string | null): Map<Ymd, string> {
  const easter = easterSunday(year);
  const out = new Map<Ymd, string>();
  const add = (ymd: Ymd, name: string, applies: boolean = true) => {
    if (applies) out.set(ymd, name);
  };
  add(ymdOf(year, 1, 1), "Neujahr");
  add(ymdOf(year, 1, 6), "Heilige Drei Könige", IN("BW", "BY", "ST")(state));
  add(ymdOf(year, 3, 8), "Internationaler Frauentag", IN("BE", "MV")(state));
  add(addDaysYmd(easter, -2), "Karfreitag");
  add(addDaysYmd(easter, 1), "Ostermontag");
  add(ymdOf(year, 5, 1), "Tag der Arbeit");
  add(addDaysYmd(easter, 39), "Christi Himmelfahrt");
  add(addDaysYmd(easter, 50), "Pfingstmontag");
  add(addDaysYmd(easter, 60), "Fronleichnam", IN("BW", "BY", "HE", "NW", "RP", "SL")(state));
  add(ymdOf(year, 8, 15), "Mariä Himmelfahrt", IN("SL")(state));
  add(ymdOf(year, 9, 20), "Weltkindertag", IN("TH")(state));
  add(ymdOf(year, 10, 3), "Tag der Deutschen Einheit");
  add(ymdOf(year, 10, 31), "Reformationstag", IN("BB", "HB", "HH", "MV", "NI", "SN", "ST", "SH", "TH")(state));
  add(ymdOf(year, 11, 1), "Allerheiligen", IN("BW", "BY", "NW", "RP", "SL")(state));
  if (IN("SN")(state)) {
    // Buß- und Bettag: Mittwoch vor dem 23. November
    let d = ymdOf(year, 11, 22);
    while (isoWeekday(d) !== 3) d = addDaysYmd(d, -1);
    add(d, "Buß- und Bettag");
  }
  add(ymdOf(year, 12, 25), "1. Weihnachtstag");
  add(ymdOf(year, 12, 26), "2. Weihnachtstag");
  return out;
}

/** Grund, warum an diesem Tag ganz geschlossen ist (Betriebsferien oder Feiertag) – sonst undefined. */
export function closedReason(ymd: Ymd, setup: OpeningSetup): string | undefined {
  const closure = setup.closures.find((c) => c.from <= ymd && ymd <= c.to);
  if (closure) return closure.label;
  if (setup.closedOnHolidays) return holidaysOf(Number(ymd.slice(0, 4)), setup.state).get(ymd);
  return undefined;
}

const hm = (t: string) => t.slice(0, 5);
const rulesOn = (ymd: Ymd, setup: OpeningSetup) =>
  closedReason(ymd, setup) ? [] : setup.rules.filter((r) => r.weekday === isoWeekday(ymd)).sort((x, y) => hm(x.opens).localeCompare(hm(y.opens)));

export type OpeningStatus =
  | { known: false }
  | { known: true; open: true; until: string }
  | { known: true; open: false; next?: { ymd: Ymd; hm: string }; reason?: string };

/** Ist jetzt geöffnet – und falls nicht: wann wieder? Ohne hinterlegte Zeiten: unbekannt (keine Behauptung). */
export function openingStatus(now: Date, setup: OpeningSetup): OpeningStatus {
  if (setup.rules.length === 0) return { known: false };
  const today = berlinYmd(now);
  const time = berlinHm(now);
  const current = rulesOn(today, setup).find((r) => hm(r.opens) <= time && time < hm(r.closes));
  if (current) return { known: true, open: true, until: hm(current.closes) };
  for (let i = 0; i <= 60; i++) {
    const day = addDaysYmd(today, i);
    const next = rulesOn(day, setup).find((r) => i > 0 || hm(r.opens) > time);
    if (next) return { known: true, open: false, next: { ymd: day, hm: hm(next.opens) }, reason: closedReason(today, setup) };
  }
  return { known: true, open: false, reason: closedReason(today, setup) };
}

/** „heute ab 14:00 Uhr“, „morgen ab 09:00 Uhr“, „am Montag ab 09:00 Uhr“, „am Montag, 4. Januar, ab 09:00 Uhr“ */
export function nextOpeningLabel(next: { ymd: Ymd; hm: string }, today: Ymd): string {
  const at = `ab ${next.hm} Uhr`;
  if (next.ymd === today) return `heute ${at}`;
  if (next.ymd === addDaysYmd(today, 1)) return `morgen ${at}`;
  const date = berlinToUtc(next.ymd, "12:00");
  if (next.ymd <= addDaysYmd(today, 6)) return `am ${formatBerlin(date, "EEEE")} ${at}`;
  return `am ${formatBerlin(date, "EEEE, d. MMMM")}, ${at}`;
}

const dm = (ymd: Ymd) => `${Number(ymd.slice(8, 10))}.${Number(ymd.slice(5, 7))}.`;

/** Kurzer Stand für Antworten auf die Frage nach den Öffnungszeiten (deutsch; das Modell überträgt ihn in die Sprache der Kundin). */
export function openingStatusLine(now: Date, setup: OpeningSetup): string | undefined {
  const status = openingStatus(now, setup);
  if (!status.known) return undefined;
  const today = berlinYmd(now);
  const lines: string[] = [];
  if (status.open) lines.push(`Stand jetzt: geöffnet bis ${status.until} Uhr.`);
  else if (status.next) lines.push(`Stand jetzt: geschlossen${status.reason ? ` (${status.reason})` : ""} – wieder geöffnet ${nextOpeningLabel(status.next, today)}.`);
  else lines.push("Stand jetzt: geschlossen.");

  // Kommende geschlossene Tage (30 Tage), die sonst geöffnet wären
  const upcoming: string[] = [];
  for (const c of setup.closures) {
    if (c.to >= today && c.from <= addDaysYmd(today, 30)) upcoming.push(`${c.from === c.to ? dm(c.from) : `${dm(c.from)} bis ${dm(c.to)}`} (${c.label})`);
  }
  if (setup.closedOnHolidays) {
    for (let i = 0; i <= 30; i++) {
      const day = addDaysYmd(today, i);
      const name = holidaysOf(Number(day.slice(0, 4)), setup.state).get(day);
      const inClosure = setup.closures.some((c) => c.from <= day && day <= c.to);
      if (name && !inClosure && setup.rules.some((r) => r.weekday === isoWeekday(day))) upcoming.push(`${dm(day)} (${name})`);
    }
  }
  if (upcoming.length) lines.push(`Geschlossen in den nächsten Wochen: ${upcoming.slice(0, 8).join(", ")}.`);
  return lines.join(" ");
}

const NUMERIC = (next: { ymd: Ymd; hm: string }) => ({ d: `${next.ymd.slice(8, 10)}.${next.ymd.slice(5, 7)}.`, t: next.hm });

/**
 * Übergabetext mit ehrlicher Erwartung: wann das Team wieder da ist. Ohne hinterlegte Zeiten bleibt der
 * allgemeine Text. `sie` gilt nur für Deutsch.
 */
export function handoffWithOpening(base: string, status: OpeningStatus, today: Ymd, language: Language, sie = false): string {
  if (!status.known) return base;
  const core = base.replace(/ ?[–-] ?(in der Regel während unserer Öffnungszeiten|usually during our opening hours|genellikle çalışma saatlerimiz içinde|как правило, в часы работы|zwykle w godzinach otwarcia|عادةً خلال ساعات العمل|зазвичай у години роботи)\.$/u, ".").replace(/, \.$/, ".");
  if (status.open) {
    const open: Record<Language, string> = {
      de: `Wir sind gerade da (bis ${status.until} Uhr).`,
      en: `We're open right now (until ${status.until}).`,
      tr: `Şu anda açığız (saat ${status.until}'e kadar).`,
      ru: `Сейчас мы работаем (до ${status.until}).`,
      pl: `Jesteśmy teraz dostępni (do ${status.until}).`,
      ar: `نحن متاحون الآن (حتى الساعة ${status.until}).`,
      uk: `Зараз ми працюємо (до ${status.until}).`,
    };
    return `${core} ${open[language]}`;
  }
  if (!status.next) return core;
  const { d, t } = NUMERIC(status.next);
  const closed: Record<Language, string> = {
    de: `Gerade ist geschlossen – wir sind ${nextOpeningLabel(status.next, today)} wieder für ${sie ? "Sie" : "dich"} da.`,
    en: `We're closed right now and will be back on ${d} at ${t}.`,
    tr: `Şu anda kapalıyız; ${d} tarihinde saat ${t} itibarıyla tekrar buradayız.`,
    ru: `Сейчас мы закрыты и снова на связи ${d} с ${t}.`,
    pl: `Obecnie mamy zamknięte – wracamy ${d} o ${t}.`,
    ar: `نحن مغلقون حاليًا وسنعود في ${d} الساعة ${t}.`,
    uk: `Зараз ми зачинені й знову на зв’язку ${d} з ${t}.`,
  };
  return `${core} ${closed[language]}`;
}

/**
 * Eingabe der Öffnungszeiten eines Tages: „9-18“, „09:00–18:00“, „11:30-14:30, 17:30-22“; leer = geschlossen.
 * Liefert Zeiträume oder einen Satz, was nicht stimmt.
 */
export function parseHoursInput(input: string): { ok: true; ranges: { opens: string; closes: string }[] } | { ok: false; error: string } {
  const text = input.trim().replace(/\s*uhr/gi, "");
  if (!text || /^(geschlossen|zu|ruhetag|-|–)$/i.test(text)) return { ok: true, ranges: [] };
  const ranges: { opens: string; closes: string }[] = [];
  for (const part of text.split(/[,;]|\bund\b/i).map((p) => p.trim()).filter(Boolean)) {
    const m = /^(\d{1,2})(?:[:.](\d{2}))?\s*(?:-|–|—|bis)\s*(\d{1,2})(?:[:.](\d{2}))?$/i.exec(part);
    if (!m) return { ok: false, error: `„${part}“ verstehe ich nicht. Schreib zum Beispiel 9-18 oder 11:30-14:30, 17:30-22.` };
    const [h1, m1, h2, m2] = [Number(m[1]), Number(m[2] ?? 0), Number(m[3]), Number(m[4] ?? 0)];
    const end = h2 === 24 && m2 === 0 ? "23:59" : `${pad(h2)}:${pad(m2)}`;
    if (h1 > 23 || m1 > 59 || (h2 > 23 && end !== "23:59") || m2 > 59) return { ok: false, error: `„${part}“ ist keine gültige Uhrzeit.` };
    const opens = `${pad(h1)}:${pad(m1)}`;
    if (end <= opens) return { ok: false, error: `Bei „${part}“ liegt das Ende vor dem Beginn.` };
    ranges.push({ opens, closes: end });
  }
  if (ranges.length > 3) return { ok: false, error: "Höchstens drei Zeiträume je Tag." };
  ranges.sort((x, y) => x.opens.localeCompare(y.opens));
  for (let i = 1; i < ranges.length; i++) {
    if (ranges[i].opens < ranges[i - 1].closes) return { ok: false, error: "Die Zeiträume überschneiden sich." };
  }
  return { ok: true, ranges };
}

/** Anzeige der gespeicherten Zeiten eines Tages im Eingabeformat. */
export function formatHoursInput(rules: OpeningRule[], weekday: number): string {
  return rules
    .filter((r) => r.weekday === weekday)
    .sort((x, y) => hm(x.opens).localeCompare(hm(y.opens)))
    .map((r) => `${hm(r.opens)}-${hm(r.closes)}`)
    .join(", ");
}

const WEEKDAY_NAMES = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];

/** Wochenübersicht aus den strukturierten Zeiten – für Betriebe, die den Wissensbaustein leer gelassen haben. */
export function openingWeekText(setup: OpeningSetup): string {
  if (setup.rules.length === 0) return "";
  return WEEKDAY_NAMES.map((name, i) => {
    const text = formatHoursInput(setup.rules, i + 1).replaceAll("-", "–");
    return `${name}: ${text ? `${text} Uhr` : "geschlossen"}`;
  }).join("\n");
}
