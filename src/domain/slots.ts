import { addDaysYmd, berlinHm, berlinToUtc, berlinYmd, isoWeekday, parseHm, type Ymd } from "@/lib/time";

export type AvailabilityRule = { trainerId: string; weekday: number; start: string; end: string };
export type BusyInterval = { trainerId: string; startsAt: Date; endsAt: Date };
export type Slot = { trainerId: string; startsAt: Date; endsAt: Date };

export const MAX_SEARCH_DAYS = 31;

function minutesOf(hm: string) {
  const { hour, minute } = parseHm(hm);
  return hour * 60 + minute;
}

function overlaps(aStart: number, aEnd: number, bStart: number, bEnd: number) {
  return aStart < bEnd && bStart < aEnd;
}

/**
 * Berechnet freie Zeitfenster aus Arbeitszeiten (Berliner Wanduhrzeit) und bestehenden Terminen.
 * Jeder Startzeitpunkt wird pro Kalendertag in UTC umgerechnet – damit sind Sommer-/Winterzeit
 * korrekt berücksichtigt. Die verbindliche Prüfung erfolgt beim Buchen erneut in der Datenbank.
 */
export function computeSlots(opts: {
  rules: AvailabilityRule[];
  busy: BusyInterval[];
  durationMinutes: number;
  dateFrom: Ymd;
  dateTo: Ymd;
  now: Date;
  leadMinutes: number;
  stepMinutes?: number;
  trainerIds?: string[];
  /** Tageszeitfenster [von, bis) als Berliner Wanduhrzeit für den Terminbeginn */
  window?: [string, string];
}): Slot[] {
  const step = opts.stepMinutes ?? 30;
  const earliest = opts.now.getTime() + opts.leadMinutes * 60_000;
  const durationMs = opts.durationMinutes * 60_000;
  const result: Slot[] = [];

  let day = opts.dateFrom < berlinYmd(opts.now) ? berlinYmd(opts.now) : opts.dateFrom;
  for (let i = 0; i < MAX_SEARCH_DAYS && day <= opts.dateTo; i++, day = addDaysYmd(day, 1)) {
    const weekday = isoWeekday(day);
    for (const rule of opts.rules) {
      if (rule.weekday !== weekday) continue;
      if (opts.trainerIds && !opts.trainerIds.includes(rule.trainerId)) continue;
      const ruleEnd = berlinToUtc(day, rule.end).getTime();
      for (let m = minutesOf(rule.start); ; m += step) {
        const hm = `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
        if (m >= 24 * 60) break;
        const start = berlinToUtc(day, hm).getTime();
        const end = start + durationMs;
        if (end > ruleEnd) break;
        if (start < earliest) continue;
        if (opts.window) {
          const wall = minutesOf(berlinHm(new Date(start)));
          if (wall < minutesOf(opts.window[0]) || wall >= minutesOf(opts.window[1])) continue;
        }
        const conflict = opts.busy.some(
          (b) => b.trainerId === rule.trainerId && overlaps(start, end, b.startsAt.getTime(), b.endsAt.getTime()),
        );
        if (!conflict) result.push({ trainerId: rule.trainerId, startsAt: new Date(start), endsAt: new Date(end) });
      }
    }
  }
  return result.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime() || a.trainerId.localeCompare(b.trainerId));
}

/**
 * Wählt bis zu `max` Vorschläge: nah an der Wunschzeit (falls genannt), sonst früheste;
 * keine zwei Vorschläge zur selben Startzeit, möglichst verteilt.
 */
export function pickSuggestions(slots: Slot[], max = 3, around?: string): Slot[] {
  const target = around ? minutesOf(around) : undefined;
  const ordered =
    target === undefined
      ? slots
      : [...slots].sort((a, b) => {
          const da = Math.abs(minutesOf(berlinHm(a.startsAt)) - target);
          const db = Math.abs(minutesOf(berlinHm(b.startsAt)) - target);
          return da - db || a.startsAt.getTime() - b.startsAt.getTime();
        });
  const picked: Slot[] = [];
  const minGapMs = target === undefined ? 90 * 60_000 : 30 * 60_000;
  for (const s of ordered) {
    if (picked.length >= max) break;
    const tooClose = picked.some((p) => Math.abs(p.startsAt.getTime() - s.startsAt.getTime()) < minGapMs);
    if (!tooClose) picked.push(s);
  }
  // Falls zu wenige verteilte Slots: auffüllen (andere Startzeit)
  for (const s of ordered) {
    if (picked.length >= max) break;
    if (!picked.some((p) => p.startsAt.getTime() === s.startsAt.getTime())) picked.push(s);
  }
  return picked.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
}
