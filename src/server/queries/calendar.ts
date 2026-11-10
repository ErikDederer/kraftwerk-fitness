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
};

export async function getCalendarWeek(ctx: StaffContext, weekStart: string) {
  const from = berlinToUtc(weekStart, "00:00").toISOString();
  const to = berlinToUtc(addDaysYmd(weekStart, 7), "00:00").toISOString();
  const [resources, rules, appts] = await Promise.all([
    ctx.db.from("resources").select("id, name, color, capacity, shared").eq("business_id", ctx.businessId).eq("active", true).order("sort").order("name"),
    ctx.db.from("availability").select("resource_id, weekday, start_time, end_time").eq("business_id", ctx.businessId),
    ctx.db
      .from("bookings")
      .select("id, resource_id, starts_at, ends_at, conversation_id, created_by, party_size, contacts(display_name), services(name)")
      .eq("business_id", ctx.businessId)
      .eq("status", "confirmed")
      .eq("is_test", false)
      .lt("starts_at", to)
      .gt("ends_at", from)
      .order("starts_at"),
  ]);
  if (resources.error || rules.error || appts.error) throw new Error("Kalender konnte nicht geladen werden");
  return {
    resources: resources.data,
    rules: rules.data.map((r) => ({ resourceId: r.resource_id, weekday: r.weekday, start: r.start_time.slice(0, 5), end: r.end_time.slice(0, 5) })),
    bookings: appts.data.map<CalendarBooking>((a) => ({
      id: a.id,
      resourceId: a.resource_id,
      startsAt: a.starts_at,
      endsAt: a.ends_at,
      contactName: a.contacts?.display_name ?? "—",
      serviceName: a.services?.name ?? "",
      conversationId: a.conversation_id,
      createdBy: a.created_by,
      partySize: a.party_size,
    })),
  };
}
