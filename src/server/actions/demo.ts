"use server";

import { BRANCH_DEMO_IDS } from "@/server/demo/branch-demos";
import { revalidatePath } from "next/cache";
import { applyDemoSeed } from "@/server/demo/apply-seed";
import { DEMO_BUSINESS_2_ID, DEMO_BUSINESS_ID } from "@/server/demo/seed-data";
import { AuthorizationError, requireStaff } from "@/server/auth/context";
import { rateLimit } from "@/server/rate-limit";
import { createServiceClient } from "@/server/supabase/clients";
import type { ActionResult } from "./inbox";

/** Nur Demo, nur Inhaber·in eines Demo-Betriebs: setzt alle fiktiven Daten auf den Ausgangszustand zurück. */
export async function resetDemo(): Promise<ActionResult> {
  try {
    const ctx = await requireStaff(["owner"]);
    if (!ctx.config.isDemo) return { ok: false, error: "Nur im Demo-Modus verfügbar." };
    if (ctx.businessId !== DEMO_BUSINESS_ID && ctx.businessId !== DEMO_BUSINESS_2_ID && !BRANCH_DEMO_IDS.includes(ctx.businessId)) return { ok: false, error: "Nur für Demo-Betriebe verfügbar." };
    if (!(await rateLimit(`demo-reset:${ctx.userId}`, 3, 60_000)).ok) return { ok: false, error: "Bitte kurz warten." };
    await applyDemoSeed(createServiceClient() as never, { now: new Date() });
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (e) {
    if (e instanceof AuthorizationError) return { ok: false, error: e.message };
    return { ok: false, error: "Zurücksetzen fehlgeschlagen." };
  }
}
