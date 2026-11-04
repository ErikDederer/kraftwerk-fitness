import { getConfigResult } from "@/server/config";
import { isAuthorizedBearer } from "@/server/scheduler/auth";
import { runSchedulerTick } from "@/server/scheduler/tick";
import { createServiceClient } from "@/server/supabase/clients";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * Scheduler-Takt (vom Cron-Container alle 5 Minuten aufgerufen).
 * Nur mit „Authorization: Bearer $CRON_SECRET“; ohne konfiguriertes Secret deaktiviert.
 * Von außen zusätzlich durch Caddy gesperrt (deploy/Caddyfile).
 */
export async function POST(request: Request) {
  const result = getConfigResult();
  if (!result.ok || !result.config.cronSecret) {
    return Response.json({ error: "Scheduler nicht konfiguriert" }, { status: 503 });
  }
  if (!isAuthorizedBearer(request.headers.get("authorization"), result.config.cronSecret)) {
    return Response.json({ error: "Nicht autorisiert" }, { status: 401 });
  }
  const jobs = await runSchedulerTick(createServiceClient(), new Date(), result.config);
  return Response.json({ ok: jobs.every((j) => j.ok), jobs }, { headers: { "Cache-Control": "no-store" } });
}
