"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { KNOWLEDGE_TOPICS } from "@/tools/schemas";
import { AuthorizationError, requireStaff } from "@/server/auth/context";
import { rateLimit } from "@/server/rate-limit";
import type { ActionResult } from "./inbox";

const knowledgeSchema = z.object({ key: z.enum(KNOWLEDGE_TOPICS), content: z.string().max(4000) });

/** Nur Inhaber·in/Admin (zusätzlich durch RLS und Spaltenrechte abgesichert). */
export async function updateKnowledge(input: { key: string; content: string }): Promise<ActionResult> {
  try {
    const ctx = await requireStaff(["owner", "admin"]);
    const parsed = knowledgeSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Text darf höchstens 4000 Zeichen haben." };
    if (!rateLimit(`knowledge:${ctx.userId}`, 30, 60_000).ok) return { ok: false, error: "Zu viele Änderungen." };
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

const profileSchema = z.object({
  name: z.string().trim().min(1).max(120),
  assistant_name: z
    .string()
    .trim()
    .regex(/^\p{L}[\p{L} .'-]{0,39}$/u, "Name der Assistenz: 1–40 Buchstaben"),
  address_form: z.enum(["du", "sie"]),
  crm_provider: z.enum(["internal", "magicline"]),
});

/** Studio-Profil (Name, Assistenz, Anrede) – nur Inhaber·in/Admin, zusätzlich RLS + Spaltenrechte. */
export async function updateBusinessProfile(input: z.infer<typeof profileSchema>): Promise<ActionResult> {
  try {
    const ctx = await requireStaff(["owner", "admin"]);
    const parsed = profileSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Ungültige Angaben." };
    if (!rateLimit(`profile:${ctx.userId}`, 20, 60_000).ok) return { ok: false, error: "Zu viele Änderungen." };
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
