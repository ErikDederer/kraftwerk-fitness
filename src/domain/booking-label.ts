import { formatStay } from "@/domain/stays";
import { berlinYmd, formatSlotLong } from "@/lib/time";

/** Lesbare Zeitangabe einer Buchung: Termin mit Uhrzeit oder Aufenthalt über Kalendertage. */
export function bookingLabel(b: { kind: string; starts_at: string; ends_at: string }, resourceKind: string): string {
  if (b.kind === "stay") return formatStay(resourceKind, berlinYmd(new Date(b.starts_at)), berlinYmd(new Date(b.ends_at)));
  return formatSlotLong(new Date(b.starts_at));
}
