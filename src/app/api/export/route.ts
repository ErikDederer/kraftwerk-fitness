import { buildBusinessExport } from "@/server/account/export";
import { AuthorizationError, requireStaff } from "@/server/auth/context";
import { isPublicDemo, PUBLIC_DEMO_BLOCKED } from "@/server/demo/public-demo";
import { log } from "@/server/log";
import { rateLimit } from "@/server/rate-limit";
import { createServiceClient } from "@/server/supabase/clients";

export const dynamic = "force-dynamic";

/** Datenexport des aktiven Betriebs als ZIP – nur Inhaber·in, nicht in der öffentlichen Demo, protokolliert. */
export async function GET() {
  if (isPublicDemo()) return new Response(PUBLIC_DEMO_BLOCKED, { status: 403 });
  let ctx;
  try {
    ctx = await requireStaff(["owner"]);
  } catch (e) {
    return new Response(e instanceof AuthorizationError ? "Den Export lädt nur die Inhaberin oder der Inhaber herunter." : "Fehler", { status: 403 });
  }
  if (!(await rateLimit(`business-export:${ctx.userId}`, 5, 60 * 60_000)).ok) return new Response("Zu viele Exporte. Bitte versuch es in einer Stunde noch einmal.", { status: 429 });
  try {
    const now = new Date();
    const { zip, counts } = await buildBusinessExport(ctx.db, { id: ctx.businessId, name: ctx.businessName }, now);
    // Protokoll schreibt nur der Server (keine Schreibrechte für angemeldete Personen)
    await createServiceClient().from("audit_events").insert({ business_id: ctx.businessId, actor_type: "staff", actor_user_id: ctx.userId, action: "business.exported", details: counts });
    const day = now.toISOString().slice(0, 10);
    return new Response(zip as BodyInit, {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="tresen-export-${day}.zip"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    log.error("account.export_failed", { error: e instanceof Error ? e : new Error("unbekannt") });
    return new Response("Der Export ist fehlgeschlagen. Bitte versuch es noch einmal.", { status: 500 });
  }
}
