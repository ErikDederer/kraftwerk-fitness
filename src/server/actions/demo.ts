"use server";

import { revalidatePath } from "next/cache";
import { applyDemoSeed } from "@/server/demo/apply-seed";
import { DEMO_STUDIO_2_ID, DEMO_STUDIO_ID } from "@/server/demo/seed-data";
import { AuthorizationError, requireStaff } from "@/server/auth/context";
import { rateLimit } from "@/server/rate-limit";
import { createServiceClient } from "@/server/supabase/clients";
import type { ActionResult } from "./inbox";

/** Nur Demo, nur Inhaber·in des Demo-Studios: setzt alle fiktiven Daten auf den Ausgangszustand zurück. */
export async function resetDemo(): Promise<ActionResult> {
  try {
    const ctx = await requireStaff(["owner"]);
    if (!ctx.config.isDemo) return { ok: false, error: "Nur im Demo-Modus verfügbar." };
    if (ctx.studioId !== DEMO_STUDIO_ID && ctx.studioId !== DEMO_STUDIO_2_ID) return { ok: false, error: "Nur für das Demo-Studio verfügbar." };
    if (!rateLimit(`demo-reset:${ctx.userId}`, 3, 60_000).ok) return { ok: false, error: "Bitte kurz warten." };
    await applyDemoSeed(createServiceClient() as never, { now: new Date() });
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (e) {
    if (e instanceof AuthorizationError) return { ok: false, error: e.message };
    return { ok: false, error: "Zurücksetzen fehlgeschlagen." };
  }
}
