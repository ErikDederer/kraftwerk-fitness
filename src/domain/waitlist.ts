import { berlinToUtc, formatBerlin, type Ymd } from "@/lib/time";

export type TimeOfDay = "morning" | "midday" | "afternoon" | "evening" | "any";
/** Gemerkter Wunsch, wenn nichts frei war – Grundlage für den Eintrag in die Warteliste. */
export type WaitlistWish = { service: string; from: Ymd; to: Ymd; timeOfDay: TimeOfDay; party: number };

const TIME_LABEL: Record<TimeOfDay, string> = { morning: "vormittags", midday: "mittags", afternoon: "nachmittags", evening: "abends", any: "" };

/** Platz bleibt nach dem Angebot so lange reserviert. */
export const WAITLIST_HOLD_MS = 2 * 60 * 60 * 1000;
/** Angebote nur tagsüber – niemand soll nachts geweckt werden. */
export const WAITLIST_QUIET = { from: "08:00", to: "21:00" };

/** z. B. „Mo., 16.11. bis Mi., 18.11., nachmittags“ */
export function waitlistPeriodLabel(from: Ymd, to: Ymd, timeOfDay: TimeOfDay): string {
  const day = (ymd: Ymd) => formatBerlin(berlinToUtc(ymd, "12:00"), "EEEEEE., d.M.");
  const period = from === to ? day(from) : `${day(from)} bis ${day(to)}`;
  return TIME_LABEL[timeOfDay] ? `${period}, ${TIME_LABEL[timeOfDay]}` : period;
}
