import "server-only";
import { defaultClientFactory, findLinkByBusiness } from "@/server/chatwoot/links";
import { deliverOutbox } from "@/server/chatwoot/outbox";
import type { AppConfig } from "@/server/config";
import { berlinYmd } from "@/lib/time";
import { getBusinessBilling, recordBudgetAlerts } from "@/server/billing/budget";
import { billAllOverages } from "@/server/billing/overage";
import { getStripe } from "@/server/billing/stripe";
import { syncAllCalendars } from "@/server/calendar";
import { budgetAlertNotifier } from "@/server/email/notify";
import { runCampaignBatch } from "@/server/campaigns/runner";
import { processDueFollowups } from "@/server/followups";
import { sendBookingReminders } from "@/server/reminders";
import { sendWeeklyReports } from "@/server/reports/weekly";
import { sendReviewRequests } from "@/server/reviews";
import { processWaitlist } from "@/server/waitlist";
import { log } from "@/server/log";
import { contactPendingLeads } from "@/server/meta/first-contact";
import { syncAllTemplates } from "@/server/meta/templates";
import { expireDeposits, refreshPendingAccounts } from "@/server/billing/deposits";
import type { Db } from "@/server/supabase/clients";

export type JobResult = { job: string; ok: boolean; detail?: Record<string, number> };

export type SchedulerJob = {
  name: string;
  run: (db: Db, now: Date, config: AppConfig) => Promise<Record<string, number>>;
};

/** Fällige Erinnerungen aller Betriebe (je Betrieb atomar in der Datenbank geprüft). */
const followupsJob: SchedulerJob = {
  name: "followups",
  async run(db, now) {
    const { data } = await db
      .from("scheduled_followups")
      .select("business_id")
      .eq("status", "scheduled")
      .lte("due_at", now.toISOString())
      .limit(500);
    const businesses = [...new Set((data ?? []).map((r) => r.business_id))];
    const total = { businesses: businesses.length, sent: 0, cancelled: 0, skipped: 0, paused: 0 };
    for (const businessId of businesses) {
      const r = await processDueFollowups(db, businessId, now);
      total.sent += r.sent;
      total.cancelled += r.cancelled;
      total.skipped += r.skipped;
      total.paused += r.paused;
    }
    return total;
  },
};

/** Zustellung ausstehender/fehlgeschlagener Antworten und Aktionen über Chatwoot (mit Backoff). */
const outboxJob: SchedulerJob = {
  name: "outbox",
  async run(db, _now, config) {
    const [{ data: msgs }, { data: acts }] = await Promise.all([
      db.from("messages").select("business_id").in("delivery_status", ["pending", "sending", "failed"]).lt("delivery_attempts", 5).limit(500),
      db.from("outbound_actions").select("business_id").in("status", ["pending", "sending", "failed"]).lt("attempts", 5).limit(500),
    ]);
    const businesses = [...new Set([...(msgs ?? []), ...(acts ?? [])].map((r) => r.business_id))];
    const factory = defaultClientFactory(config);
    const total = { businesses: businesses.length, sent: 0, failed: 0, actions: 0, actionsFailed: 0 };
    for (const businessId of businesses) {
      const link = await findLinkByBusiness(db, businessId);
      if (!link) continue;
      const r = await deliverOutbox(db, link, factory(link));
      total.sent += r.sent;
      total.failed += r.failed;
      total.actions += r.actions;
      total.actionsFailed += r.actionsFailed;
    }
    return total;
  },
};

/** Je laufender Kampagne höchstens EIN kleines Paket pro Takt. */
const campaignsJob: SchedulerJob = {
  name: "campaigns",
  async run(db, now, config) {
    const { data } = await db.from("campaigns").select("id, business_id").eq("status", "running").order("started_at").limit(100);
    const total = { campaigns: data?.length ?? 0, sent: 0, failed: 0 };
    for (const c of data ?? []) {
      const r = await runCampaignBatch(db, config, c.business_id, c.id, now);
      total.sent += r.sent;
      total.failed += r.failed;
    }
    return total;
  },
};

/** Budgetwarnungen (80 %/100 %) für Betriebe mit Abo. */
const budgetJob: SchedulerJob = {
  name: "budget",
  async run(db, now, config) {
    const { data } = await db.from("business_subscriptions").select("business_id").neq("status", "canceled").limit(1000);
    let alerts = 0;
    for (const s of data ?? []) {
      const billing = await getBusinessBilling(db, s.business_id, now);
      alerts += await recordBudgetAlerts(db, s.business_id, billing, budgetAlertNotifier(db, config, s.business_id, billing));
    }
    return { businesses: data?.length ?? 0, alerts };
  },
};

/** Testbuchungen und Testanfragen aus dem Testchat nach 24 Stunden entfernen. */
const testBookingsJob: SchedulerJob = {
  name: "test-bookings",
  async run(db) {
    const [bookings, inquiries] = await Promise.all([db.rpc("purge_test_bookings"), db.rpc("purge_test_inquiries")]);
    if (bookings.error || inquiries.error) throw new Error("Testdaten konnten nicht entfernt werden");
    return { removed: bookings.data ?? 0, inquiries: inquiries.data ?? 0 };
  },
};

/**
 * Mehrverbrauch des Vormonats als Rechnungsposition an Stripe (Regel „nach Verbrauch“).
 * Läuft in der ersten Monatswoche; jeder Betrieb und Monat wird höchstens einmal berechnet.
 */
const overageJob: SchedulerJob = {
  name: "overage",
  async run(db, now, config): Promise<Record<string, number>> {
    // außerhalb der ersten Monatswoche bzw. ohne Stripe: nichts zu tun
    if (Number(berlinYmd(now).slice(8, 10)) > 7) return { outside_window: 1 };
    const stripe = getStripe(config);
    if (!stripe) return { stripe_not_configured: 1 };
    return billAllOverages(db, stripe, now);
  },
};

/** Kalender-Abgleich: neue Buchungen in den verbundenen Kalender eintragen, abgesagte entfernen. */
const calendarJob: SchedulerJob = {
  name: "calendar",
  run: (db, now, config) => syncAllCalendars(db, config, now),
};

/** Terminerinnerungen: je Buchung höchstens eine, nur im offenen Nachrichtenfenster oder mit freigegebener Vorlage. */
const remindersJob: SchedulerJob = {
  name: "booking-reminders",
  run: (db, now, config) => sendBookingReminders(db, config, now),
};

/** Warteliste: frei gewordene Plätze der ersten wartenden Person anbieten, abgelaufene Angebote freigeben. */
const waitlistJob: SchedulerJob = {
  name: "waitlist",
  run: (db, now, config) => processWaitlist(db, config, now),
};

/** Bewertungsbitten nach dem Termin – nur mit Einwilligung, höchstens eine je Buchung. */
const reviewsJob: SchedulerJob = {
  name: "review-requests",
  run: (db, now, config) => sendReviewRequests(db, config, now),
};

/** Freigabe-Status der WhatsApp-Vorlagen aus Meta – stündlich genügt (Takt läuft häufiger). */
let lastTemplateSync = 0;
const metaTemplatesJob: SchedulerJob = {
  name: "meta-templates",
  async run(db, now, config): Promise<Record<string, number>> {
    if (now.getTime() - lastTemplateSync < 60 * 60_000) return { not_due: 1 };
    lastTemplateSync = now.getTime();
    return syncAllTemplates(db, config);
  },
};

/** Leads aus Anzeigen, die nicht selbst geschrieben haben: einmal anschreiben (Einwilligung, Vorlage, Budget). */
const leadContactJob: SchedulerJob = {
  name: "lead-first-contact",
  run: (db, now, config) => contactPendingLeads(db, config, now),
};

/** Anzahlungen: nicht rechtzeitig bezahlte Termine freigeben; Stripe-Konten in Einrichtung nachfragen. */
const depositsJob: SchedulerJob = {
  name: "deposits",
  async run(db, now, config): Promise<Record<string, number>> {
    const expired = await expireDeposits(db, now);
    const accounts = await refreshPendingAccounts(db, getStripe(config), now);
    return { ...expired, ...Object.fromEntries(Object.entries(accounts).map(([k, v]) => [`accounts_${k}`, v])) };
  },
};

/** Wochenbericht per E-Mail (montags, je Betrieb und Woche einmal). */
const weeklyReportJob: SchedulerJob = {
  name: "weekly-report",
  run: (db, now, config) => sendWeeklyReports(db, config, now),
};

export const SCHEDULER_JOBS: SchedulerJob[] = [followupsJob, remindersJob, waitlistJob, reviewsJob, outboxJob, campaignsJob, budgetJob, testBookingsJob, overageJob, calendarJob, weeklyReportJob, metaTemplatesJob, leadContactJob, depositsJob];

/** Führt alle Jobs nacheinander aus; ein Fehler in einem Job stoppt die anderen nicht. */
export async function runSchedulerTick(
  db: Db,
  now: Date,
  config: AppConfig,
  jobs: SchedulerJob[] = SCHEDULER_JOBS,
): Promise<JobResult[]> {
  const results: JobResult[] = [];
  for (const job of jobs) {
    try {
      results.push({ job: job.name, ok: true, detail: await job.run(db, now, config) });
    } catch (e) {
      // Ein Job darf die anderen nicht aufhalten; der Fehler steht strukturiert im Log (ohne Inhalte)
      log.error("scheduler.job_failed", { job: job.name, error: e instanceof Error ? e : new Error("unbekannt") });
      results.push({ job: job.name, ok: false });
    }
  }
  return results;
}
