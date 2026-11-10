/**
 * Stay-Modell: Aufenthalte und Mieten über Kalendertage (Hotel, Ferienwohnung, Camping, Vermietung, Verleih).
 * Reine Logik – Zeitraum aus Freitext, Intervall je Einheit, freie Einheiten. Verbindlich prüft die Datenbank (book_stay).
 */
import { addDaysYmd, berlinToUtc, isoWeekday, parseYmd, type Ymd } from "@/lib/time";
import { normalize, u } from "./intents";

export const STAY_MAX_NIGHTS = 30;
export const STAY_MAX_AHEAD_DAYS = 365;

/** Fahrzeuge und Boote werden tageweise vermietet (auch nur einen Tag), alles andere nächteweise. */
export function isDayRental(kind: string): boolean {
  return kind === "vehicle" || kind === "boat";
}

export function daysBetween(from: Ymd, to: Ymd): number {
  const a = parseYmd(from);
  const b = parseYmd(to);
  return Math.round((Date.UTC(b.year, b.month - 1, b.day) - Date.UTC(a.year, a.month - 1, a.day)) / 86_400_000);
}

/** Belegter Zeitraum einer Einheit – identisch zu book_stay in der Datenbank. */
export function stayInterval(kind: string, from: Ymd, to: Ymd): { startsAt: Date; endsAt: Date } {
  return isDayRental(kind)
    ? { startsAt: berlinToUtc(from, "08:00"), endsAt: berlinToUtc(to, "20:00") }
    : { startsAt: berlinToUtc(from, "15:00"), endsAt: berlinToUtc(to, "11:00") };
}

/** Ist der Zeitraum für diese Art Einheit grundsätzlich buchbar? */
export function validStayRange(kind: string, from: Ymd, to: Ymd, today: Ymd): "ok" | "past" | "order" | "too_long" {
  if (from < today) return "past";
  if (isDayRental(kind) ? to < from : to <= from) return "order";
  if (daysBetween(from, to) > STAY_MAX_NIGHTS || daysBetween(today, from) > STAY_MAX_AHEAD_DAYS) return "too_long";
  return "ok";
}

const WD = ["", "Mo.", "Di.", "Mi.", "Do.", "Fr.", "Sa.", "So."];
function shortDay(ymd: Ymd): string {
  const { month, day } = parseYmd(ymd);
  return `${WD[isoWeekday(ymd)]}, ${String(day).padStart(2, "0")}.${String(month).padStart(2, "0")}.`;
}

/** „Fr., 13.11. – So., 15.11. (2 Nächte)“ bzw. „… (3 Tage)“ bei Tagesmiete. */
export function formatStay(kind: string, from: Ymd, to: Ymd): string {
  if (isDayRental(kind)) {
    const days = daysBetween(from, to) + 1;
    return days === 1 ? `${shortDay(from)} (1 Tag)` : `${shortDay(from)} – ${shortDay(to)} (${days} Tage)`;
  }
  const nights = daysBetween(from, to);
  return `${shortDay(from)} – ${shortDay(to)} (${nights} ${nights === 1 ? "Nacht" : "Nächte"})`;
}

export type StayBusy = { resourceId: string; startsAt: Date; endsAt: Date };
export type StayResource = { id: string; name: string; kind: string; capacity: number };

/** Freie Einheiten für den Zeitraum: genug Plätze, keine Überschneidung; kleinste passende zuerst. */
export function freeForStay<R extends StayResource>(resources: readonly R[], busy: readonly StayBusy[], from: Ymd, to: Ymd, party: number): R[] {
  return resources
    .filter((r) => {
      if (party > r.capacity) return false;
      const { startsAt, endsAt } = stayInterval(r.kind, from, to);
      return !busy.some((b) => b.resourceId === r.id && b.startsAt < endsAt && startsAt < b.endsAt);
    })
    .map((r, i) => ({ r, i }))
    .sort((a, b) => a.r.capacity - b.r.capacity || a.i - b.i)
    .map((x) => x.r);
}

const MONTHS: Record<string, number> = {
  januar: 1, jan: 1, februar: 2, feb: 2, märz: 3, maerz: 3, mrz: 3, april: 4, apr: 4, mai: 5, juni: 6, jun: 6, juli: 7, jul: 7,
  august: 8, aug: 8, september: 9, sep: 9, sept: 9, oktober: 10, okt: 10, november: 11, nov: 11, dezember: 12, dez: 12,
};
const WEEKDAYS: Record<string, number> = { montag: 1, dienstag: 2, mittwoch: 3, donnerstag: 4, freitag: 5, samstag: 6, sonnabend: 6, sonntag: 7 };
const MONTH_RE = Object.keys(MONTHS).join("|");
const WEEKDAY_RE = Object.keys(WEEKDAYS).join("|");
const COUNT_WORDS: Record<string, number> = { eine: 1, einen: 1, ein: 1, zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, vierzehn: 14 };

function ymd(y: number, m: number, d: number): Ymd | undefined {
  if (m < 1 || m > 12 || d < 1 || d > 31) return undefined;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return undefined;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** Nächstes Vorkommen von Tag/Monat ab `notBefore` (dieses oder nächstes Jahr). */
function upcoming(day: number, month: number, year: number | undefined, notBefore: Ymd): Ymd | undefined {
  if (year !== undefined) return ymd(year < 100 ? 2000 + year : year, month, day);
  const y = parseYmd(notBefore).year;
  const first = ymd(y, month, day);
  if (first && first >= notBefore) return first;
  return ymd(y + 1, month, day);
}

function nextWeekday(from: Ymd, weekday: number, allowSame: boolean): Ymd {
  let diff = (weekday - isoWeekday(from) + 7) % 7;
  if (diff === 0 && !allowSame) diff = 7;
  return addDaysYmd(from, diff);
}

/** Einzelnes Datum: „12.“, „12.11.“, „12. November“, „Freitag“, „heute“, „morgen“, „übermorgen“. */
function parseDay(raw: string, today: Ymd, notBefore: Ymd, fallbackMonth?: { month: number; year?: number }): { date: Ymd; month?: number; year?: number } | undefined {
  const t = raw.trim();
  if (/^heute$/.test(t)) return { date: today };
  if (/^übermorgen$/.test(t)) return { date: addDaysYmd(today, 2) };
  if (/^morgen$/.test(t)) return { date: addDaysYmd(today, 1) };
  const wd = new RegExp(`^(?:am |den )?(${WEEKDAY_RE})$`).exec(t);
  if (wd) return { date: nextWeekday(notBefore, WEEKDAYS[wd[1]], true) };
  const numeric = /^(?:(?:am|den) )?(?:(?:mo|di|mi|do|fr|sa|so)\.?,? )?(\d{1,2})\.(?:\s?(\d{1,2})\.?(?:\s?(\d{2,4}))?)?$/.exec(t);
  if (numeric) {
    const day = Number(numeric[1]);
    const month = numeric[2] ? Number(numeric[2]) : fallbackMonth?.month;
    const year = numeric[3] ? Number(numeric[3]) : numeric[2] ? undefined : fallbackMonth?.year;
    if (month === undefined) {
      // Nur der Tag („vom 12. bis 14.“): der nächste solche Tag ab notBefore
      const base = parseYmd(notBefore);
      const sameMonth = ymd(base.year, base.month, day);
      if (sameMonth && sameMonth >= notBefore) return { date: sameMonth, month: base.month, year: base.year };
      const next = base.month === 12 ? ymd(base.year + 1, 1, day) : ymd(base.year, base.month + 1, day);
      return next ? { date: next, month: parseYmd(next).month, year: parseYmd(next).year } : undefined;
    }
    const date = upcoming(day, month, year, notBefore);
    return date ? { date, month, year: parseYmd(date).year } : undefined;
  }
  const named = new RegExp(`^(?:(?:am|den) )?(\\d{1,2})\\.? (${MONTH_RE})\\.?(?: (\\d{4}))?$`).exec(t);
  if (named) {
    const month = MONTHS[named[2]];
    const date = upcoming(Number(named[1]), month, named[3] ? Number(named[3]) : undefined, notBefore);
    return date ? { date, month, year: parseYmd(date).year } : undefined;
  }
  return undefined;
}

const DAY_TOKEN = `(?:heute|übermorgen|morgen|(?:am |den )?(?:${WEEKDAY_RE})|(?:(?:am|den) )?\\d{1,2}\\.(?:\\s?\\d{1,2}\\.?(?:\\s?\\d{2,4})?| (?:${MONTH_RE})\\.?(?: \\d{4})?)?)`;
const RANGE_RE = u(new RegExp(`(?:\\bvom |\\bvon |\\bab |\\b)(${DAY_TOKEN}) ?(?:bis(?: zum| einschließlich)?|–|-|bis zum) ?(${DAY_TOKEN})(?![\\d:])`));
const COUNT_RE = u(/\b(\d{1,2}|eine|einen|ein|zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn|vierzehn) (nächte|nacht|übernachtung(?:en)?|tage|tag|wochen|woche)\b/);
const SINGLE_RE = u(new RegExp(`(?:\\bab |\\bam |\\bfür |\\b)(${DAY_TOKEN})(?![\\d:]| ?uhr)`));

export type DateRange = { from: Ymd; to: Ymd };

/**
 * Liest einen Zeitraum aus deutschem Freitext:
 * „vom 12. bis 14.“, „3. bis 10. August“, „12.11.–14.11.“, „von Freitag bis Sonntag“, „2 Nächte ab Freitag“,
 * „morgen“ (nur Tagesmiete sinnvoll: from = to). Für Übernachtungen mit nur einem Datum und ohne Dauer
 * gibt es kein Ergebnis mit to > from – der Aufrufer fragt dann nach der Abreise.
 */
export function parseDateRange(text: string, today: Ymd): DateRange | { from: Ymd; to?: undefined } | undefined {
  const t = normalize(text).replace(/[,!?]/g, " ").replace(/\s+/g, " ").trim();

  const range = RANGE_RE.exec(t);
  if (range) {
    // Der Monat steht oft nur beim zweiten Datum („3. bis 10. August“) → erst das Ende lesen
    const endNamesMonth = new RegExp(`\\d{1,2}\\.\\s?\\d{1,2}|${MONTH_RE}`).test(range[2]);
    const endFirst = endNamesMonth ? parseDay(range[2], today, today) : undefined;
    const start = parseDay(range[1], today, today, endFirst?.month !== undefined ? { month: endFirst.month, year: endFirst.year } : undefined);
    if (start) {
      const end = parseDay(range[2], today, start.date, start.month !== undefined ? { month: start.month, year: start.year } : undefined);
      if (end && end.date >= start.date) return { from: start.date, to: end.date };
      // „28. bis 2.“ ohne Monat → Ende im Folgemonat
      if (end && end.date < start.date) {
        const again = parseDay(range[2], today, addDaysYmd(start.date, 1));
        if (again && again.date > start.date) return { from: start.date, to: again.date };
      }
    }
  }

  const count = COUNT_RE.exec(t);
  const single = SINGLE_RE.exec(t.replace(COUNT_RE, " "));
  const start = single ? parseDay(single[1], today, today) : undefined;
  if (count && start) {
    const n = /^\d+$/.test(count[1]) ? Number(count[1]) : COUNT_WORDS[count[1]];
    const unit = count[2];
    if (n >= 1) {
      if (unit.startsWith("woche")) return { from: start.date, to: addDaysYmd(start.date, n * 7) };
      if (unit.startsWith("tag")) return { from: start.date, to: addDaysYmd(start.date, n - 1) };
      return { from: start.date, to: addDaysYmd(start.date, n) };
    }
  }
  if (start) return { from: start.date };
  return undefined;
}

/**
 * Unterscheidende Wörter der Einheiten („doppel“, „familie“, „transporter“): Wörter ab vier Buchstaben,
 * die nicht in jedem Namen vorkommen. Damit passt „Doppelzimmer“ zu „Zimmer 102 (Doppel)“, aber nicht zu allen Zimmern.
 */
export function distinctiveWords(names: readonly string[]): Map<string, string[]> {
  const words = names.map((n) => [...new Set(n.toLowerCase().split(/[^\p{L}]+/u).filter((w) => w.length >= 4))]);
  const out = new Map<string, string[]>();
  names.forEach((n, i) => out.set(n, words[i].filter((w) => names.length === 1 || !words.every((other) => other.includes(w)))));
  return out;
}

/** Einheiten, deren unterscheidendes Wort im Text vorkommt (leer = kein besonderer Wunsch erkannt). */
export function matchResourcesByText<R extends { name: string }>(resources: readonly R[], text: string): R[] {
  const t = text.toLowerCase();
  const words = distinctiveWords(resources.map((r) => r.name));
  if (resources.length < 2) return [];
  return resources.filter((r) => t.includes(r.name.toLowerCase()) || (words.get(r.name) ?? []).some((w) => t.includes(w)));
}
