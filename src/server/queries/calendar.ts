import "server-only";
import { addDaysYmd, berlinToUtc } from "@/lib/time";
import type { StaffContext } from "@/server/auth/context";

export type CalendarAppointment = {
  id: string;
  trainerId: string;
  startsAt: string;
  endsAt: string;
  contactName: string;
  serviceName: string;
  conversationId: string | null;
  createdBy: string;
};

export async function getCalendarWeek(ctx: StaffContext, weekStart: string) {
  const from = berlinToUtc(weekStart, "00:00").toISOString();
  const to = berlinToUtc(addDaysYmd(weekStart, 7), "00:00").toISOString();
  const [trainers, rules, appts] = await Promise.all([
    ctx.db.from("trainers").select("id, name, color").eq("business_id", ctx.businessId).eq("active", true).order("name"),
    ctx.db.from("trainer_availability").select("trainer_id, weekday, start_time, end_time").eq("business_id", ctx.businessId),
    ctx.db
      .from("appointments")
      .select("id, trainer_id, starts_at, ends_at, conversation_id, created_by, contacts(display_name), services(name)")
      .eq("business_id", ctx.businessId)
      .eq("status", "confirmed")
      .eq("is_test", false)
      .lt("starts_at", to)
      .gt("ends_at", from)
      .order("starts_at"),
  ]);
  if (trainers.error || rules.error || appts.error) throw new Error("Kalender konnte nicht geladen werden");
  return {
    trainers: trainers.data,
    rules: rules.data.map((r) => ({ trainerId: r.trainer_id, weekday: r.weekday, start: r.start_time.slice(0, 5), end: r.end_time.slice(0, 5) })),
    appointments: appts.data.map<CalendarAppointment>((a) => ({
      id: a.id,
      trainerId: a.trainer_id,
      startsAt: a.starts_at,
      endsAt: a.ends_at,
      contactName: a.contacts?.display_name ?? "—",
      serviceName: a.services?.name ?? "",
      conversationId: a.conversation_id,
      createdBy: a.created_by,
    })),
  };
}
