import { TZDate } from "@date-fns/tz";
import { format } from "date-fns";
import { de } from "date-fns/locale";

/** Zeitzone des Betriebs. Speicherung immer in UTC (timestamptz), Darstellung in Europe/Berlin. */
export const BUSINESS_TZ = "Europe/Berlin";

/** Kalenderdatum ohne Uhrzeit, z. B. "2026-10-13". */
export type Ymd = string;

const YMD_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const HM_RE = /^(\d{2}):(\d{2})(?::\d{2})?$/;

export function parseYmd(ymd: Ymd): { year: number; month: number; day: number } {
  const m = YMD_RE.exec(ymd);
  if (!m) throw new Error(`Ungültiges Datum: ${ymd}`);
  return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
}

export function parseHm(hm: string): { hour: number; minute: number } {
  const m = HM_RE.exec(hm);
  if (!m) throw new Error(`Ungültige Uhrzeit: ${hm}`);
  return { hour: Number(m[1]), minute: Number(m[2]) };
}

/** Wandelt eine Berliner Wanduhrzeit an einem Kalendertag in einen UTC-Zeitpunkt. */
export function berlinToUtc(ymd: Ymd, hm: string): Date {
  const { year, month, day } = parseYmd(ymd);
  const { hour, minute } = parseHm(hm);
  return new Date(new TZDate(year, month - 1, day, hour, minute, BUSINESS_TZ).getTime());
}

/** Berliner Kalenderdatum eines Zeitpunkts. */
export function berlinYmd(date: Date): Ymd {
  return format(new TZDate(date.getTime(), BUSINESS_TZ), "yyyy-MM-dd");
}

/** Berliner Uhrzeit "HH:mm" eines Zeitpunkts. */
export function berlinHm(date: Date): string {
  return format(new TZDate(date.getTime(), BUSINESS_TZ), "HH:mm");
}

/** ISO-Wochentag (1 = Montag … 7 = Sonntag) eines Kalendertags. */
export function isoWeekday(ymd: Ymd): number {
  const { year, month, day } = parseYmd(ymd);
  const d = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return d === 0 ? 7 : d;
}

export function addDaysYmd(ymd: Ymd, days: number): Ymd {
  const { year, month, day } = parseYmd(ymd);
  const d = new Date(Date.UTC(year, month - 1, day + days));
  return d.toISOString().slice(0, 10);
}

/** Montag der Woche, in der der Kalendertag liegt. */
export function startOfWeekYmd(ymd: Ymd): Ymd {
  return addDaysYmd(ymd, 1 - isoWeekday(ymd));
}

export function formatBerlin(date: Date, pattern: string): string {
  return format(new TZDate(date.getTime(), BUSINESS_TZ), pattern, { locale: de });
}

/** z. B. "Mittwoch, 14. Oktober, 10:00 Uhr" */
export function formatSlotLong(date: Date): string {
  return `${formatBerlin(date, "EEEE, d. MMMM")}, ${formatBerlin(date, "HH:mm")} Uhr`;
}

/** z. B. "Mi., 14.10., 10:00" */
export function formatSlotShort(date: Date): string {
  return formatBerlin(date, "EEEEEE., dd.MM., HH:mm");
}

export function formatDateTime(date: Date | string): string {
  return formatBerlin(new Date(date), "dd.MM.yyyy, HH:mm");
}

export function formatRelativeDayLabel(ymd: Ymd, today: Ymd): string {
  if (ymd === today) return "Heute";
  if (ymd === addDaysYmd(today, 1)) return "Morgen";
  const { year, month, day } = parseYmd(ymd);
  return format(new Date(year, month - 1, day), "EEEE, d. MMMM", { locale: de });
}
