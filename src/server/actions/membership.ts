"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { AuthorizationError, requireStaff } from "@/server/auth/context";
import { getConfig } from "@/server/config";
import { processDueFollowups, type FollowupRunResult } from "@/server/followups";
import { rateLimit } from "@/server/rate-limit";
import { createServiceClient } from "@/server/supabase/clients";
import type { ActionResult } from "./inbox";

const TOKEN_RE = /^[0-9a-f]{48}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

function fail(e: unknown): { ok: false; error: string } {
  if (e instanceof AuthorizationError) return { ok: false, error: e.message };
  return { ok: false, error: "Die Aktion konnte nicht ausgeführt werden." };
}

function revalidateAll() {
  for (const p of ["/kontakte", "/gespraeche", "/"]) revalidatePath(p);
}

/** Nur Demo: verarbeitet Erinnerungen so, als wären 24 Stunden vergangen. Mehrfaches Drücken sendet nichts erneut. */
export async function simulate24Hours(): Promise<ActionResult<FollowupRunResult>> {
  try {
    const ctx = await requireStaff();
    if (!ctx.config.isDemo) return { ok: false, error: "Nur im Demo-Modus verfügbar." };
    if (!(await rateLimit(`sim24:${ctx.userId}`, 20, 60_000)).ok) return { ok: false, error: "Zu viele Aktionen." };
    const result = await processDueFollowups(createServiceClient(), ctx.businessId, new Date(Date.now() + DAY_MS));
    revalidateAll();
    return { ok: true, data: result };
  } catch (e) {
    return fail(e);
  }
}

/** Nur Demo: simuliert eine unklare Rückmeldung des Anmeldeanbieters. */
export async function simulateUnknownStatus(flowId: string): Promise<ActionResult> {
  try {
    const ctx = await requireStaff();
    if (!ctx.config.isDemo) return { ok: false, error: "Nur im Demo-Modus verfügbar." };
    const id = z.uuid().safeParse(flowId);
    if (!id.success) return { ok: false, error: "Ungültiger Eintrag." };
    const { data: flow } = await ctx.db.from("membership_flows").select("token").eq("business_id", ctx.businessId).eq("id", id.data).maybeSingle();
    if (!flow) return { ok: false, error: "Eintrag nicht gefunden." };
    await createServiceClient().rpc("membership_record_event", {
      p_token: flow.token,
      p_event: "unknown",
      p_external_id: `demo-unknown:${id.data}:${Date.now()}`,
    });
    revalidateAll();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** Team bestätigt den Abschluss nach eigener Prüfung beim Anbieter. */
export async function confirmMembership(flowId: string): Promise<ActionResult> {
  try {
    const ctx = await requireStaff();
    const id = z.uuid().safeParse(flowId);
    if (!id.success) return { ok: false, error: "Ungültiger Eintrag." };
    const { error } = await ctx.db.rpc("staff_confirm_membership", { p_flow_id: id.data });
    if (error) return { ok: false, error: "Eintrag nicht gefunden oder keine Berechtigung." };
    revalidateAll();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/**
 * Öffentliche Demo-Anmeldeseite: simuliert die Rückmeldung „abgeschlossen“ des Anbieters.
 * Kein Vertrag, keine Zahlung. Nur im Demo-Modus; Token ist nicht erratbar; dedupliziert.
 */
export async function simulateMembershipCompletion(token: string): Promise<ActionResult> {
  try {
    const config = getConfig();
    if (!config.isDemo) return { ok: false, error: "In dieser Umgebung ist keine Simulation möglich." };
    if (!TOKEN_RE.test(token)) return { ok: false, error: "Ungültiger Link." };
    const ip = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
    if (!(await rateLimit(`sim-complete:${ip}`, 20, 60_000)).ok) return { ok: false, error: "Zu viele Versuche." };
    const { data, error } = await createServiceClient().rpc("membership_record_event", {
      p_token: token,
      p_event: "completed",
      p_external_id: `demo-complete:${token}`,
    });
    if (error || data === "not_found") return { ok: false, error: "Link ungültig oder abgelaufen." };
    revalidatePath(`/mitgliedschaft/${token}`);
    revalidateAll();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}
