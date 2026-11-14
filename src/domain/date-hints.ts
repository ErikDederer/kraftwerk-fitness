import { addDaysYmd, isoWeekday, parseYmd, type Ymd } from "@/lib/time";
import { normalize, u } from "./intents";

export type TimeOfDay = "morning" | "midday" | "afternoon" | "evening" | "any";

export type DateHint = {
  dateFrom: Ymd;
  dateTo: Ymd;
  timeOfDay: TimeOfDay;
  /** Gewünschte Uhrzeit "HH:mm", falls genannt */
  around?: string;
};

const WEEKDAYS: Record<string, number> = {
  montag: 1, dienstag: 2, mittwoch: 3, donnerstag: 4, freitag: 5, samstag: 6, sonnabend: 6, sonntag: 7,
  mo: 1, di: 2, mi: 3, do: 4, fr: 5, sa: 6, so: 7,
};

/** Zeitfenster (Berliner Wanduhrzeit) je Tageszeit. */
export const TIME_OF_DAY_WINDOWS: Record<TimeOfDay, [string, string]> = {
  // „Vormittag“ bis 12 Uhr, „Mittag“ 11:30–14 Uhr, „Nachmittag“ ab 13 Uhr (Beginn des Termins, Ende exklusiv)
  morning: ["06:00", "12:00"],
  midday: ["11:30", "14:00"],
  afternoon: ["13:00", "17:00"],
  evening: ["17:00", "23:00"],
  any: ["00:00", "23:59"],
};

function nextWeekday(today: Ymd, weekday: number, allowToday: boolean): Ymd {
  const current = isoWeekday(today);
  let diff = (weekday - current + 7) % 7;
  if (diff === 0 && !allowToday) diff = 7;
  return addDaysYmd(today, diff);
}

function detectTimeOfDay(t: string): TimeOfDay | undefined {
  if (u(/\b(vormittags?|morgens|früh|frühmorgens)\b/).test(t)) return "morning";
  if (u(/\b(mittags?|mittagspause)\b/).test(t)) return "midday";
  if (u(/\b(nachmittags?)\b/).test(t)) return "afternoon";
  if (u(/\b(abends?|feierabend|nach der arbeit)\b/).test(t)) return "evening";
  return undefined;
}

function detectAround(t: string): string | undefined {
  const m = u(/\b(?:um|gegen|ab|so um)?\s*(\d{1,2})(?::(\d{2}))?\s*(?:uhr|h)\b/).exec(t) ?? u(/\b(\d{1,2}):(\d{2})\b/).exec(t);
  if (!m) return undefined;
  const h = Number(m[1]);
  const min = m[2] ? Number(m[2]) : 0;
  if (h > 23 || min > 59) return undefined;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

/**
 * Liest grobe Termin-Wünsche aus deutschem Freitext („morgen nachmittag“, „am Freitag um 17 Uhr“,
 * „nächste Woche“, „15.10.“). Gibt undefined zurück, wenn weder Tag noch Tageszeit erkennbar sind.
 */
export function parseDateHint(text: string, today: Ymd, nowHm?: string): DateHint | undefined {
  const t = normalize(text);
  const timeOfDay = detectTimeOfDay(t);
  const around = detectAround(t);

  let dateFrom: Ymd | undefined;
  let dateTo: Ymd | undefined;

  if (u(/\bübermorgen\b/).test(t)) {
    dateFrom = dateTo = addDaysYmd(today, 2);
  } else if (u(/\bmorgen\b/).test(t) && !u(/\bguten morgen\b/).test(t)) {
    dateFrom = dateTo = addDaysYmd(today, 1);
  } else if (u(/\bheute\b/).test(t)) {
    dateFrom = dateTo = today;
  } else if (u(/\bübernächste[n]? woche\b|\bin (zwei|2) wochen\b/).test(t)) {
    // die Woche nach der nächsten: Montag bis Samstag
    dateFrom = addDaysYmd(nextWeekday(today, 1, false), 7);
    dateTo = addDaysYmd(dateFrom, 5);
  } else if (u(/\bnächste[n]? woche\b/).test(t)) {
    dateFrom = nextWeekday(today, 1, false);
    dateTo = addDaysYmd(dateFrom, 5);
  } else if (u(/\b(diese|dieser|diesen) woche\b/).test(t) || u(/\bwochenende\b/).test(t)) {
    if (u(/\bwochenende\b/).test(t)) {
      dateFrom = nextWeekday(today, 6, true);
      dateTo = addDaysYmd(dateFrom, 1);
    } else {
      dateFrom = today;
      dateTo = addDaysYmd(today, 7 - isoWeekday(today));
    }
  } else {
    const dm = u(/\b(\d{1,2})\.(\d{1,2})\.?(\d{2,4})?\b/).exec(t);
    if (dm) {
      const { year } = parseYmd(today);
      const day = Number(dm[1]);
      const month = Number(dm[2]);
      let y = dm[3] ? Number(dm[3].length === 2 ? `20${dm[3]}` : dm[3]) : year;
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        let candidate = `${y}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
        if (!dm[3] && candidate < today) {
          y += 1;
          candidate = `${y}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
        }
        dateFrom = dateTo = candidate;
      }
    } else {
      for (const [name, wd] of Object.entries(WEEKDAYS)) {
        if (name.length <= 2) continue; // Kürzel nur mit Punkt, s. u.
        if (u(`\\b${name}s?\\b`).test(t)) {
          // „Dienstag um 19 Uhr“ am Dienstagabend meint den nächsten Dienstag: heute zählt nur,
          // solange die genannte Uhrzeit noch vor uns liegt (ohne Uhrzeit: bis 20 Uhr).
          const passed = nowHm !== undefined && (around ? around <= nowHm : nowHm >= "20:00");
          dateFrom = dateTo = nextWeekday(today, wd, !passed);
          break;
        }
      }
      if (!dateFrom) {
        const abbr = /\b(mo|di|mi|do|fr|sa|so)\.(?!\d)/.exec(t);
        if (abbr) dateFrom = dateTo = nextWeekday(today, WEEKDAYS[abbr[1]], true);
      }
    }
  }

  if (!dateFrom && !timeOfDay && !around) return undefined;
  if (!dateFrom) {
    // Nur Tageszeit genannt → die nächsten Tage durchsuchen
    dateFrom = today;
    dateTo = addDaysYmd(today, 6);
  }
  return { dateFrom, dateTo: dateTo ?? dateFrom, timeOfDay: timeOfDay ?? "any", around };
}
