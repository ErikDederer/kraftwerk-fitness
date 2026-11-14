"use server";

import { publicDemoBlock } from "@/server/demo/public-demo";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { knowledgeTopic } from "@/tools/schemas";
import { AuthorizationError, requireStaff } from "@/server/auth/context";
import { rateLimit } from "@/server/rate-limit";
import { createServiceClient } from "@/server/supabase/clients";
import type { ActionResult } from "./inbox";

const knowledgeSchema = z.object({ key: knowledgeTopic, content: z.string().max(4000) });

/** Nur Inhaber·in/Admin (zusätzlich durch RLS und Spaltenrechte abgesichert). */
export async function updateKnowledge(input: { key: string; content: string }): Promise<ActionResult> {
  try {
    const ctx = await requireStaff(["owner", "admin"]);
    const parsed = knowledgeSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Text darf höchstens 4000 Zeichen haben." };
    if (!(await rateLimit(`knowledge:${ctx.userId}`, 30, 60_000)).ok) return { ok: false, error: "Zu viele Änderungen." };
    const { data, error } = await ctx.db
      .from("knowledge_items")
      .update({ content: parsed.data.content.trim(), updated_by: ctx.userId })
      .eq("business_id", ctx.businessId)
      .eq("key", parsed.data.key)
      .select("id");
    if (error || !data?.length) return { ok: false, error: "Speichern nicht möglich." };
    revalidatePath("/assistentin");
    return { ok: true };
  } catch (e) {
    if (e instanceof AuthorizationError) return { ok: false, error: e.message };
    return { ok: false, error: "Speichern nicht möglich." };
  }
}

const settingsSchema = z.object({
  assistant_enabled: z.boolean(),
  followup_enabled: z.boolean(),
  booking_lead_minutes: z.number().int().min(0).max(10080),
  booking_reminder_hours: z.union([z.literal(2), z.literal(24), z.literal(48)]).nullable(),
});

export async function updateBusinessSettings(input: z.infer<typeof settingsSchema>): Promise<ActionResult> {
  try {
    const ctx = await requireStaff(["owner", "admin"]);
    const parsed = settingsSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Ungültige Einstellungen." };
    const { data, error } = await ctx.db.from("businesses").update(parsed.data).eq("id", ctx.businessId).select("id");
    if (error || !data?.length) return { ok: false, error: "Speichern nicht möglich." };
    revalidatePath("/assistentin");
    revalidatePath("/");
    return { ok: true };
  } catch (e) {
    if (e instanceof AuthorizationError) return { ok: false, error: e.message };
    return { ok: false, error: "Speichern nicht möglich." };
  }
}

const bookingLinkSchema = z
  .string()
  .trim()
  .max(300)
  .refine((v) => v === "" || /^https:\/\/[^\s]{4,}$/.test(v), "Der Link muss mit https:// beginnen.")
  .refine((v) => {
    if (v === "") return true;
    try {
      return new URL(v).protocol === "https:";
    } catch {
      return false;
    }
  }, "Das ist kein gültiger Link.");

/**
 * Buchungslink der eigenen Software (z. B. Treatwell, Booksy, OpenTable). Gesetzt: Die Assistentin verschickt
 * den Link und bucht nicht selbst. Leer: eigener Kalender. Nur Inhaber·in/Admin (zusätzlich RLS + Spaltenrechte).
 */
export async function updateExternalBookingLink(url: string): Promise<ActionResult> {
  try {
    const ctx = await requireStaff(["owner", "admin"]);
    const parsed = bookingLinkSchema.safeParse(url);
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Ungültiger Link." };
    if (ctx.branch.booking_model === "lead") return { ok: false, error: "Dein Betrieb nimmt Anfragen auf – ein Buchungslink ist hier nicht nötig." };
    if (!(await rateLimit(`booking-link:${ctx.userId}`, 20, 60_000)).ok) return { ok: false, error: "Zu viele Änderungen – bitte kurz warten." };
    const { data, error } = await ctx.db
      .from("businesses")
      .update({ external_booking_url: parsed.data || null })
      .eq("id", ctx.businessId)
      .select("id");
    if (error || !data?.length) return { ok: false, error: "Speichern nicht möglich." };
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (e) {
    if (e instanceof AuthorizationError) return { ok: false, error: e.message };
    return { ok: false, error: "Speichern nicht möglich." };
  }
}

const profileSchema = z.object({
  name: z.string().trim().min(1).max(120),
  assistant_name: z
    .string()
    .trim()
    .regex(/^\p{L}[\p{L} .'-]{0,39}$/u, "Name der Assistenz: 1–40 Buchstaben"),
  address_form: z.enum(["du", "sie"]),
  crm_provider: z.enum(["internal", "magicline"]),
});

/** Profil (Name, Assistenz, Anrede) – nur Inhaber·in/Admin, zusätzlich RLS + Spaltenrechte. */
export async function updateBusinessProfile(input: z.infer<typeof profileSchema>): Promise<ActionResult> {
  try {
    const ctx = await requireStaff(["owner", "admin"]);
    const parsed = profileSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Ungültige Angaben." };
    if (!(await rateLimit(`profile:${ctx.userId}`, 20, 60_000)).ok) return { ok: false, error: "Zu viele Änderungen." };
    const { data, error } = await ctx.db.from("businesses").update(parsed.data).eq("id", ctx.businessId).select("id");
    if (error || !data?.length) return { ok: false, error: "Speichern nicht möglich." };
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (e) {
    if (e instanceof AuthorizationError) return { ok: false, error: e.message };
    return { ok: false, error: "Speichern nicht möglich." };
  }
}

const savingsSchema = z.object({
  savings_minutes_per_reply: z.coerce.number().min(0).max(60),
  savings_hourly_rate_eur: z.coerce.number().min(0).max(200),
});

/** Monatliche Kosten der bisherigen Lösung für den Kostenvergleich (leer = kein Vergleich) – nur Inhaber·in/Admin. */
export async function updateCostComparison(input: { monthlyEur: number | null }): Promise<ActionResult> {
  try {
    const ctx = await requireStaff(["owner", "admin"]);
    const parsed = z.number().min(0).max(100000).nullable().safeParse(input.monthlyEur);
    if (!parsed.success) return { ok: false, error: "Bitte einen Betrag zwischen 0 und 100.000 € angeben." };
    const value = parsed.data === null ? null : Math.round(parsed.data * 100) / 100;
    const { data, error } = await ctx.db.from("businesses").update({ savings_comparison_monthly_eur: value }).eq("id", ctx.businessId).select("id");
    if (error || !data?.length) return { ok: false, error: "Speichern nicht möglich." };
    revalidatePath("/start");
    return { ok: true };
  } catch (e) {
    if (e instanceof AuthorizationError) return { ok: false, error: e.message };
    return { ok: false, error: "Speichern nicht möglich." };
  }
}

/** Annahmen der Ersparnisrechnung (Dashboard) – nur Inhaber·in/Admin. */
export async function updateSavingsAssumptions(input: { minutes: number; rate: number }): Promise<ActionResult> {
  try {
    const ctx = await requireStaff(["owner", "admin"]);
    const parsed = savingsSchema.safeParse({ savings_minutes_per_reply: input.minutes, savings_hourly_rate_eur: input.rate });
    if (!parsed.success) return { ok: false, error: "Bitte Minuten (0–60) und Stundensatz (0–200 €) angeben." };
    const { data, error } = await ctx.db.from("businesses").update(parsed.data).eq("id", ctx.businessId).select("id");
    if (error || !data?.length) return { ok: false, error: "Speichern nicht möglich." };
    revalidatePath("/start");
    return { ok: true };
  } catch (e) {
    if (e instanceof AuthorizationError) return { ok: false, error: e.message };
    return { ok: false, error: "Speichern nicht möglich." };
  }
}

/**
 * Sprachmodell des Betriebs (nur Inhaber·in/Admin). Wählbar sind nur serverseitig freigegebene Anbieter;
 * null = Standard von Tresen. Ein nicht freigegebener Wunsch wird abgelehnt statt still ignoriert.
 */
export async function updateModelProvider(provider: string | null): Promise<ActionResult> {
  // In der öffentlichen Demo gesperrt (wirkt nach außen, verändert Konten oder nimmt echte Daten auf)
  const demoBlock = publicDemoBlock();
  if (demoBlock) return demoBlock;
  try {
    const ctx = await requireStaff(["owner", "admin"]);
    const available = ctx.config.assistant.available ?? [];
    if (provider !== null && !(available as string[]).includes(provider)) {
      return { ok: false, error: "Dieses Sprachmodell ist für deinen Betrieb nicht freigeschaltet." };
    }
    if (!(await rateLimit(`model-provider:${ctx.userId}`, 10, 60_000)).ok) return { ok: false, error: "Zu viele Änderungen – bitte kurz warten." };
    const { data, error } = await ctx.db
      .from("businesses")
      .update({ assistant_provider: provider as "anthropic" | "openai" | null })
      .eq("id", ctx.businessId)
      .select("id");
    if (error || !data?.length) return { ok: false, error: "Speichern nicht möglich." };
    revalidatePath("/einstellungen");
    return { ok: true };
  } catch (e) {
    if (e instanceof AuthorizationError) return { ok: false, error: e.message };
    return { ok: false, error: "Speichern nicht möglich." };
  }
}

const reviewSchema = z.object({ enabled: z.boolean(), url: bookingLinkSchema });

/** Bewertungsbitte nach dem Termin: Schalter und Link zur Bewertungsseite (nur Inhaber·in/Admin). */
export async function updateReviewSettings(input: { enabled: boolean; url: string }): Promise<ActionResult> {
  try {
    const ctx = await requireStaff(["owner", "admin"]);
    const parsed = reviewSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Das ist kein gültiger Link." };
    const url = parsed.data.url === "" ? null : parsed.data.url;
    if (parsed.data.enabled && !url) return { ok: false, error: "Trag zuerst den Link zu deiner Bewertungsseite ein." };
    const { data, error } = await createServiceClient()
      .from("businesses")
      .update({ review_request_enabled: parsed.data.enabled, review_url: url })
      .eq("id", ctx.businessId)
      .select("id");
    if (error || !data?.length) return { ok: false, error: "Speichern nicht möglich." };
    revalidatePath("/assistentin");
    return { ok: true };
  } catch (e) {
    if (e instanceof AuthorizationError) return { ok: false, error: e.message };
    return { ok: false, error: "Speichern nicht möglich." };
  }
}
