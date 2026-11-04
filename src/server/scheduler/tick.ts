import "server-only";
import { processDueFollowups } from "@/server/followups";
import type { Db } from "@/server/supabase/clients";

export type JobResult = { job: string; ok: boolean; detail?: Record<string, number> };

export type SchedulerJob = { name: string; run: (db: Db, now: Date) => Promise<Record<string, number>> };

/** Fällige Erinnerungen aller Studios (je Studio atomar in der Datenbank geprüft). */
const followupsJob: SchedulerJob = {
  name: "followups",
  async run(db, now) {
    const { data } = await db
      .from("scheduled_followups")
      .select("studio_id")
      .eq("status", "scheduled")
      .lte("due_at", now.toISOString())
      .limit(500);
    const studios = [...new Set((data ?? []).map((r) => r.studio_id))];
    const total = { studios: studios.length, sent: 0, cancelled: 0, skipped: 0, paused: 0 };
    for (const studioId of studios) {
      const r = await processDueFollowups(db, studioId, now);
      total.sent += r.sent;
      total.cancelled += r.cancelled;
      total.skipped += r.skipped;
      total.paused += r.paused;
    }
    return total;
  },
};

export const SCHEDULER_JOBS: SchedulerJob[] = [followupsJob];

/** Führt alle Jobs nacheinander aus; ein Fehler in einem Job stoppt die anderen nicht. */
export async function runSchedulerTick(db: Db, now: Date, jobs: SchedulerJob[] = SCHEDULER_JOBS): Promise<JobResult[]> {
  const results: JobResult[] = [];
  for (const job of jobs) {
    try {
      results.push({ job: job.name, ok: true, detail: await job.run(db, now) });
    } catch {
      results.push({ job: job.name, ok: false });
    }
  }
  return results;
}
