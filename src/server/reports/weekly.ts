import { scoped, type BusinessScope } from "@/server/business-scope";
import "server-only";
import { addDaysYmd, berlinHm, berlinToUtc, berlinYmd, formatBerlin, isoWeekday, startOfWeekYmd, type Ymd } from "@/lib/time";
import { getBranchPackage } from "@/server/branches";
import type { AppConfig } from "@/server/config";
import { getEmailSender, type EmailSender } from "@/server/email/mailer";
import { notifyAdmins } from "@/server/email/notify";
import { weeklyReportEmail, type WeeklyStats } from "@/server/email/templates";
import type { Db } from "@/server/supabase/clients";

/** Vorwoche (Montag bis Sonntag, Europe/Berlin) relativ zu `now`. */
export function previousWeek(now: Date): { weekStart: Ymd; from: Date; to: Date; label: string } {
  const thisMonday = startOfWeekYmd(berlinYmd(now));
  const weekStart = addDaysYmd(thisMonday, -7);
  const sunday = addDaysYmd(thisMonday, -1);
  const day = (ymd: Ymd) => formatBerlin(berlinToUtc(ymd, "12:00"), "d. MMMM");
  return { weekStart, from: berlinToUtc(weekStart, "00:00"), to: berlinToUtc(thisMonday, "00:00"), label: `${day(weekStart)} bis ${day(sunday)}` };
}

export async function collectWeeklyStats(db: Db, businessId: string, from: Date, to: Date, savings: { minutesPerReply: number; hourlyRateEur: number }): Promise<WeeklyStats> {
  const { data, error } = await db.rpc("weekly_report_stats", { p_business_id: businessId, p_from: from.toISOString(), p_to: to.toISOString() });
  if (error || !data) throw new Error("Kennzahlen konnten nicht geladen werden");
  const d = data as Record<string, number>;
  const savedMinutes = (d.assistant_replies ?? 0) * savings.minutesPerReply;
  return {
    conversations: d.conversations ?? 0,
    assistantReplies: d.assistant_replies ?? 0,
    bookings: d.bookings ?? 0,
    bookingsByAssistant: d.bookings_by_assistant ?? 0,
    inquiries: d.inquiries ?? 0,
    openHandoffs: d.open_handoffs ?? 0,
    savedMinutes,
    savedEur: Math.round((savedMinutes / 60) * savings.hourlyRateEur * 100) / 100,
  };
}

/**
 * Wochenbericht: montags ab 7 Uhr, je Betrieb und Woche höchstens einmal (Merker in weekly_reports).
 * Ohne SMTP wird nichts verschickt und nichts gemerkt; schlägt der Versand fehl, versucht es der nächste Takt erneut.
 * Wochen ganz ohne Aktivität werden nicht gemeldet.
 */
export async function sendWeeklyReports(
  db: Db,
  config: AppConfig,
  now: Date,
  sender: EmailSender | null = getEmailSender(config),
  scope?: BusinessScope | null,
): Promise<Record<string, number>> {
  if (isoWeekday(berlinYmd(now)) !== 1 || berlinHm(now) < "07:00") return { outside_window: 1 };
  if (!sender) return { smtp_not_configured: 1 };
  const week = previousWeek(now);
  const total = { sent: 0, empty: 0, failed: 0, already: 0 };
  const { data: businesses, error } = await scoped(
    db.from("businesses").select("id, name, assistant_name, branch_code, savings_minutes_per_reply, savings_hourly_rate_eur").eq("weekly_report_enabled", true),
    scope,
    "id",
  ).limit(5000);
  if (error) throw new Error("Betriebe konnten nicht gelesen werden");
  const { data: done } = await db.from("weekly_reports").select("business_id").eq("week_start", week.weekStart).limit(5000);
  const sentAlready = new Set((done ?? []).map((r) => r.business_id));

  for (const b of businesses ?? []) {
    if (sentAlready.has(b.id)) {
      total.already++;
      continue;
    }
    const stats = await collectWeeklyStats(db, b.id, week.from, week.to, {
      minutesPerReply: Number(b.savings_minutes_per_reply ?? 3),
      hourlyRateEur: Number(b.savings_hourly_rate_eur ?? 0),
    });
    const active = stats.conversations + stats.bookings + stats.inquiries + stats.openHandoffs > 0;
    // Erst merken (parallele Takte verschicken nicht doppelt), bei Fehlschlag wieder freigeben
    const { error: claimError } = await db.from("weekly_reports").insert({ business_id: b.id, week_start: week.weekStart, status: active ? "sent" : "empty" });
    if (claimError) {
      total.already++;
      continue;
    }
    if (!active) {
      total.empty++;
      continue;
    }
    const pkg = await getBranchPackage(db, b.branch_code ?? "");
    const outcome = await notifyAdmins(
      db,
      config,
      b.id,
      "weekly_report",
      (to) =>
        weeklyReportEmail({
          to,
          businessName: b.name,
          assistantName: b.assistant_name?.trim() || "Die Assistentin",
          weekLabel: week.label,
          stats,
          bookingPlural: pkg.vocabulary.booking_plural,
          leadModel: pkg.booking_model === "lead",
          baseUrl: config.baseUrl,
        }),
      sender,
    );
    if (outcome === "sent") total.sent++;
    else {
      await db.from("weekly_reports").delete().eq("business_id", b.id).eq("week_start", week.weekStart);
      total.failed++;
    }
  }
  return total;
}
