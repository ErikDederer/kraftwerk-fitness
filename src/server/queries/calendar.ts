import { maskName } from "@/domain/presentation";
import { presentationMode } from "@/server/presentation";
import "server-only";
import { addDaysYmd, berlinToUtc } from "@/lib/time";
import type { StaffContext } from "@/server/auth/context";

export type CalendarBooking = {
  id: string;
  resourceId: string;
  startsAt: string;
  endsAt: string;
  contactName: string;
  serviceName: string;
  conversationId: string | null;
  createdBy: string;
  partySize: number;
  /** Anzahlung (falls verlangt): offen, bezahlt, zu spät bezahlt, verfallen */
  deposit?: { status: string; amountCents: number } | null;
};

function depositOf(raw: unknown): CalendarBooking["deposit"] {
  const d = (Array.isArray(raw) ? raw[0] : raw) as { status?: string; amount_cents?: number } | null | undefined;
  return d?.status ? { status: d.status, amountCents: d.amount_cents ?? 0 } : null;
}

export async function getCalendarWeek(ctx: StaffContext, weekStart: string) {
  const from = berlinToUtc(weekStart, "00:00").toISOString();
  const to = berlinToUtc(addDaysYmd(weekStart, 7), "00:00").toISOString();
  const [resources, rules, appts] = await Promise.all([
    ctx.db.from("resources").select("id, name, color, capacity, shared").eq("business_id", ctx.businessId).eq("active", true).order("sort").order("name"),
    ctx.db.from("availability").select("resource_id, weekday, start_time, end_time").eq("business_id", ctx.businessId),
    ctx.db
      .from("bookings")
      .select("id, resource_id, starts_at, ends_at, conversation_id, created_by, party_size, contacts(display_name), services(name), booking_deposits(status, amount_cents)")
      .eq("business_id", ctx.businessId)
      .eq("status", "confirmed")
      .eq("is_test", false)
      .lt("starts_at", to)
      .gt("ends_at", from)
      .order("starts_at"),
  ]);
  if (resources.error || rules.error || appts.error) throw new Error("Kalender konnte nicht geladen werden");
  const hide = await presentationMode();
  return {
    resources: resources.data,
    rules: rules.data.map((r) => ({ resourceId: r.resource_id, weekday: r.weekday, start: r.start_time.slice(0, 5), end: r.end_time.slice(0, 5) })),
    bookings: appts.data.map<CalendarBooking>((a) => ({
      id: a.id,
      resourceId: a.resource_id,
      startsAt: a.starts_at,
      endsAt: a.ends_at,
      contactName: hide ? maskName(a.contacts?.display_name) : (a.contacts?.display_name ?? "—"),
      serviceName: a.services?.name ?? "",
      conversationId: a.conversation_id,
      createdBy: a.created_by,
      partySize: a.party_size,
      deposit: depositOf(a.booking_deposits),
    })),
  };
}

export type OccupancyBooking = CalendarBooking & { isTest: boolean };

/**
 * Belegungsplan (Stay-Modell): Einheiten und alle Aufenthalte, die den Zeitraum berühren.
 * Testbuchungen aus dem Testchat sind enthalten und gekennzeichnet – sie blockieren nichts Echtes.
 */
export async function getOccupancy(ctx: StaffContext, from: string, days: number) {
  const start = berlinToUtc(from, "00:00").toISOString();
  const end = berlinToUtc(addDaysYmd(from, days), "00:00").toISOString();
  const [resources, bookings] = await Promise.all([
    ctx.db.from("resources").select("id, name, color, capacity, kind").eq("business_id", ctx.businessId).eq("active", true).order("sort").order("name"),
    ctx.db
      .from("bookings")
      .select("id, resource_id, starts_at, ends_at, conversation_id, created_by, party_size, is_test, contacts(display_name), services(name)")
      .eq("business_id", ctx.businessId)
      .eq("status", "confirmed")
      .lt("starts_at", end)
      .gt("ends_at", start)
      .order("starts_at")
      .limit(500),
  ]);
  if (resources.error || bookings.error) throw new Error("Belegungsplan konnte nicht geladen werden");
  const hide = await presentationMode();
  return {
    resources: resources.data,
    bookings: bookings.data.map<OccupancyBooking>((a) => ({
      id: a.id,
      resourceId: a.resource_id,
      startsAt: a.starts_at,
      endsAt: a.ends_at,
      contactName: hide ? maskName(a.contacts?.display_name) : (a.contacts?.display_name ?? "—"),
      serviceName: a.services?.name ?? "",
      conversationId: a.conversation_id,
      createdBy: a.created_by,
      partySize: a.party_size,
      isTest: a.is_test,
    })),
  };
}
