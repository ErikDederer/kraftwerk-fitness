"use server";

import { publicDemoBlock } from "@/server/demo/public-demo";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { calendarProvider, isCalendarProvider } from "@/server/calendar";
import type { CalendarTokens } from "@/server/calendar/types";
import { AuthorizationError, requireStaff } from "@/server/auth/context";
import { connectorErrorMessage } from "@/server/connectors/http";
import { disconnectConnection, readConnectionSecret, saveConnection } from "@/server/connectors/store";
import { getWabaName } from "@/server/meta/graph";
import { syncTemplatesForBusiness } from "@/server/meta/templates";
import { newToken } from "@/server/crypto/secretbox";
import { rateLimit } from "@/server/rate-limit";
import { createServiceClient } from "@/server/supabase/clients";
import type { ActionResult } from "./inbox";

const fail = (e: unknown, fallback: string): { ok: false; error: string } => ({ ok: false, error: e instanceof AuthorizationError ? e.message : fallback });

/** Kalender trennen: Zugriff beim Anbieter widerrufen (soweit möglich) und Zugangsdaten bei uns sofort löschen. */
export async function disconnectCalendar(provider: string): Promise<ActionResult> {
  // In der öffentlichen Demo gesperrt (wirkt nach außen, verändert Konten oder nimmt echte Daten auf)
  const demoBlock = publicDemoBlock();
  if (demoBlock) return demoBlock;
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
  // In der öffentlichen Demo gesperrt (wirkt nach außen, verändert Konten oder nimmt echte Daten auf)
  const demoBlock = publicDemoBlock();
  if (demoBlock) return demoBlock;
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
  // In der öffentlichen Demo gesperrt (wirkt nach außen, verändert Konten oder nimmt echte Daten auf)
  const demoBlock = publicDemoBlock();
  if (demoBlock) return demoBlock;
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

const metaSchema = z.object({
  wabaId: z.string().trim().regex(/^\d{5,30}$/, { error: "Die Kontonummer (WABA-ID) besteht nur aus Ziffern." }),
  pageId: z.string().trim().regex(/^(\d{5,30})?$/, { error: "Die Seiten-ID besteht nur aus Ziffern." }),
  accessToken: z.string().trim().min(40, { error: "Das Zugriffstoken ist zu kurz – bitte vollständig einfügen." }).max(600),
});

/**
 * Meta verbinden: Zugangsdaten werden sofort bei Meta geprüft und nur verschlüsselt gespeichert.
 * Danach läuft der Abgleich der Vorlagen automatisch; Leads kommen über den Webhook.
 */
export async function connectMeta(input: { wabaId: string; pageId: string; accessToken: string }): Promise<ActionResult> {
  // In der öffentlichen Demo gesperrt (wirkt nach außen, verändert Konten oder nimmt echte Daten auf)
  const demoBlock = publicDemoBlock();
  if (demoBlock) return demoBlock;
  try {
    const ctx = await requireStaff(["owner", "admin"]);
    if (!(await rateLimit(`meta-connect:${ctx.userId}`, 10, 60 * 60_000)).ok) return { ok: false, error: "Zu viele Versuche – bitte später noch einmal." };
    const p = metaSchema.safeParse(input);
    if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Bitte prüf die Angaben." };
    let name: string;
    try {
      name = await getWabaName({ token: p.data.accessToken, version: ctx.config.meta?.graphVersion }, p.data.wabaId);
    } catch (e) {
      return { ok: false, error: `Meta hat die Zugangsdaten nicht angenommen: ${connectorErrorMessage(e)}` };
    }
    const db = createServiceClient();
    const saved = await saveConnection(db, ctx.config, {
      businessId: ctx.businessId,
      provider: "meta",
      secret: { accessToken: p.data.accessToken },
      accountLabel: name || `Konto ${p.data.wabaId}`,
      config: { wabaId: p.data.wabaId, ...(p.data.pageId ? { pageId: p.data.pageId } : {}) },
    });
    if (!saved.ok) return saved;
    // erster Abgleich sofort – ein Fehler hier macht die Verbindung nicht ungültig
    await syncTemplatesForBusiness(db, ctx.config, ctx.businessId).catch(() => undefined);
    revalidatePath("/einstellungen");
    return { ok: true };
  } catch (e) {
    return fail(e, "Verbinden nicht möglich. Bitte versuch es noch einmal.");
  }
}

export async function disconnectMeta(): Promise<ActionResult> {
  // In der öffentlichen Demo gesperrt (wirkt nach außen, verändert Konten oder nimmt echte Daten auf)
  const demoBlock = publicDemoBlock();
  if (demoBlock) return demoBlock;
  try {
    const ctx = await requireStaff(["owner", "admin"]);
    const done = await disconnectConnection(createServiceClient(), ctx.businessId, "meta");
    revalidatePath("/einstellungen");
    return done ? { ok: true } : { ok: false, error: "Diese Verbindung besteht nicht mehr." };
  } catch (e) {
    return fail(e, "Trennen nicht möglich. Bitte versuch es noch einmal.");
  }
}

/** Wartezeit, nach der ein Lead aus einer Anzeige angeschrieben wird, wenn er nicht selbst schreibt (null = nie). */
export async function setLeadContactDelay(minutes: number | null): Promise<ActionResult> {
  try {
    const ctx = await requireStaff(["owner", "admin"]);
    if (minutes !== null && ![60, 120, 1440].includes(minutes)) return { ok: false, error: "Ungültige Auswahl." };
    const { data, error } = await createServiceClient().from("businesses").update({ lead_contact_after_minutes: minutes }).eq("id", ctx.businessId).select("id");
    if (error || !data?.length) return { ok: false, error: "Speichern nicht möglich. Bitte versuch es noch einmal." };
    revalidatePath("/einstellungen");
    return { ok: true };
  } catch (e) {
    return fail(e, "Speichern nicht möglich. Bitte versuch es noch einmal.");
  }
}

const depositSchema = z.object({
  holdMinutes: z.union([z.literal(30), z.literal(60), z.literal(120), z.literal(240), z.literal(1440)]),
  services: z.array(z.object({ id: z.uuid(), euros: z.string().trim().max(10) })).max(100),
});

/** Anzahlung je Leistung (in Euro, leer = keine) und Frist bis zur Freigabe. */
export async function saveDepositSettings(input: z.input<typeof depositSchema>): Promise<ActionResult> {
  try {
    const ctx = await requireStaff(["owner", "admin"]);
    const demoBlock = publicDemoBlock();
    if (demoBlock) return demoBlock;
    const p = depositSchema.safeParse(input);
    if (!p.success) return { ok: false, error: "Ungültige Eingabe." };
    const db = createServiceClient();
    for (const s of p.data.services) {
      const text = s.euros.replace(",", ".");
      if (text !== "" && !/^\d{1,4}(\.\d{1,2})?$/.test(text)) return { ok: false, error: `„${s.euros}“ ist kein Betrag. Schreib zum Beispiel 20 oder 15,50.` };
      const cents = text === "" ? null : Math.round(Number(text) * 100);
      if (cents !== null && cents > 0 && cents < 50) return { ok: false, error: "Eine Anzahlung muss mindestens 0,50 € betragen." };
      const { error } = await db.from("services").update({ deposit_cents: cents || null }).eq("business_id", ctx.businessId).eq("id", s.id);
      if (error) return { ok: false, error: "Speichern nicht möglich. Bitte versuch es noch einmal." };
    }
    await db.from("businesses").update({ deposit_hold_minutes: p.data.holdMinutes }).eq("id", ctx.businessId);
    await db.from("audit_events").insert({ business_id: ctx.businessId, actor_type: "staff", actor_user_id: ctx.userId, action: "payments.deposits_updated" });
    revalidatePath("/einstellungen");
    return { ok: true };
  } catch (e) {
    return fail(e, "Speichern nicht möglich. Bitte versuch es noch einmal.");
  }
}
