"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { calendarProvider, isCalendarProvider } from "@/server/calendar";
import type { CalendarTokens } from "@/server/calendar/types";
import { AuthorizationError, requireStaff } from "@/server/auth/context";
import { disconnectConnection, readConnectionSecret } from "@/server/connectors/store";
import { newToken } from "@/server/crypto/secretbox";
import { rateLimit } from "@/server/rate-limit";
import { createServiceClient } from "@/server/supabase/clients";
import type { ActionResult } from "./inbox";

const fail = (e: unknown, fallback: string): { ok: false; error: string } => ({ ok: false, error: e instanceof AuthorizationError ? e.message : fallback });

/** Kalender trennen: Zugriff beim Anbieter widerrufen (soweit möglich) und Zugangsdaten bei uns sofort löschen. */
export async function disconnectCalendar(provider: string): Promise<ActionResult> {
  try {
    const ctx = await requireStaff(["owner", "admin"]);
    if (!isCalendarProvider(provider)) return { ok: false, error: "Unbekannte Verbindung." };
    if (!(await rateLimit(`disconnect:${ctx.userId}`, 10, 60_000)).ok) return { ok: false, error: "Zu viele Aktionen – bitte kurz warten." };
    const db = createServiceClient();
    const tokens = await readConnectionSecret<CalendarTokens>(db, ctx.config, ctx.businessId, provider);
    if (tokens) {
      // Widerruf ist ein Bonus – auch wenn er scheitert, werden die Zugangsdaten bei uns gelöscht
      await calendarProvider(ctx.config, provider)?.revoke(tokens).catch(() => undefined);
    }
    const done = await disconnectConnection(db, ctx.businessId, provider);
    revalidatePath("/einstellungen");
    return done ? { ok: true } : { ok: false, error: "Diese Verbindung besteht nicht mehr." };
  } catch (e) {
    return fail(e, "Trennen nicht möglich. Bitte versuch es noch einmal.");
  }
}

const MAX_FEEDS = 10;

/**
 * Kalender-Abo (iCal) anlegen. Die Adresse wird genau einmal gezeigt – gespeichert ist nur ihr Hash.
 * Optional für eine einzelne Ressource (z. B. nur die Termine einer Stylistin).
 */
export async function createCalendarFeed(resourceId: string | null): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  try {
    const ctx = await requireStaff(["owner", "admin"]);
    if (ctx.branch.booking_model === "lead") return { ok: false, error: "Dein Betrieb hat keinen Kalender." };
    if (resourceId !== null && !z.uuid().safeParse(resourceId).success) return { ok: false, error: "Ungültige Auswahl." };
    if (!(await rateLimit(`ical-create:${ctx.userId}`, 10, 60 * 60_000)).ok) return { ok: false, error: "Zu viele Abos in kurzer Zeit – bitte später erneut." };
    const db = createServiceClient();
    if (resourceId) {
      const { data: res } = await db.from("resources").select("id").eq("id", resourceId).eq("business_id", ctx.businessId).maybeSingle();
      if (!res) return { ok: false, error: "Ungültige Auswahl." };
    }
    const { count } = await db.from("calendar_feeds").select("id", { count: "exact", head: true }).eq("business_id", ctx.businessId).is("revoked_at", null);
    if ((count ?? 0) >= MAX_FEEDS) return { ok: false, error: `Höchstens ${MAX_FEEDS} Abos. Widerrufe eines, das du nicht mehr brauchst.` };
    const { token, hash } = newToken(32);
    const { error } = await db.from("calendar_feeds").insert({ business_id: ctx.businessId, resource_id: resourceId, token_hash: hash });
    if (error) return { ok: false, error: "Anlegen nicht möglich." };
    await db.from("audit_events").insert({ business_id: ctx.businessId, actor_type: "staff", actor_user_id: ctx.userId, action: "calendar_feed.created" });
    revalidatePath("/einstellungen");
    return { ok: true, url: `${ctx.config.baseUrl}/api/ical/${token}.ics` };
  } catch (e) {
    return fail(e, "Anlegen nicht möglich.");
  }
}

export async function revokeCalendarFeed(feedId: string): Promise<ActionResult> {
  try {
    const ctx = await requireStaff(["owner", "admin"]);
    if (!z.uuid().safeParse(feedId).success) return { ok: false, error: "Ungültiges Abo." };
    const db = createServiceClient();
    const { data } = await db.from("calendar_feeds").update({ revoked_at: new Date().toISOString() }).eq("id", feedId).eq("business_id", ctx.businessId).is("revoked_at", null).select("id");
    if (!data?.length) return { ok: false, error: "Dieses Abo gibt es nicht mehr." };
    await db.from("audit_events").insert({ business_id: ctx.businessId, actor_type: "staff", actor_user_id: ctx.userId, action: "calendar_feed.revoked" });
    revalidatePath("/einstellungen");
    return { ok: true };
  } catch (e) {
    return fail(e, "Widerrufen nicht möglich.");
  }
}

/** Wochenbericht per E-Mail ein- oder ausschalten (nur Inhaber·in/Admin). */
export async function setWeeklyReport(enabled: boolean): Promise<ActionResult> {
  try {
    const ctx = await requireStaff(["owner", "admin"]);
    if (typeof enabled !== "boolean") return { ok: false, error: "Ungültig." };
    const { data, error } = await createServiceClient().from("businesses").update({ weekly_report_enabled: enabled }).eq("id", ctx.businessId).select("id");
    if (error || !data?.length) return { ok: false, error: "Speichern nicht möglich. Bitte versuch es noch einmal." };
    revalidatePath("/einstellungen");
    return { ok: true };
  } catch (e) {
    return fail(e, "Speichern nicht möglich. Bitte versuch es noch einmal.");
  }
}
