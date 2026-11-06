"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { AuthorizationError, requireStaff, type StaffContext } from "@/server/auth/context";
import { rateLimit } from "@/server/rate-limit";
import { createServiceClient } from "@/server/supabase/clients";
import type { ActionResult } from "./inbox";

/** Trainer·innen und Wochenzeiten – nur Inhaber·in/Admin (Service-Client nach Rollenprüfung, business-gebunden). */
async function admin(fn: (ctx: StaffContext) => Promise<ActionResult>): Promise<ActionResult> {
  try {
    const ctx = await requireStaff(["owner", "admin"]);
    if (!rateLimit(`schedule:${ctx.userId}`, 60, 60_000).ok) return { ok: false, error: "Zu viele Änderungen." };
    const r = await fn(ctx);
    if (r.ok) {
      revalidatePath("/assistentin");
      revalidatePath("/termine");
    }
    return r;
  } catch (e) {
    if (e instanceof AuthorizationError) return { ok: false, error: e.message };
    return { ok: false, error: "Speichern nicht möglich." };
  }
}

const COLORS = ["emerald", "sky", "violet", "amber", "rose", "teal"] as const;

export async function addTrainer(name: string): Promise<ActionResult> {
  return admin(async (ctx) => {
    const n = z.string().trim().min(1).max(80).safeParse(name);
    if (!n.success) return { ok: false, error: "Bitte einen Namen angeben." };
    const db = createServiceClient();
    const { count } = await db.from("trainers").select("id", { count: "exact", head: true }).eq("business_id", ctx.businessId);
    const { error } = await db.from("trainers").insert({ business_id: ctx.businessId, name: n.data, color: COLORS[(count ?? 0) % COLORS.length] });
    return error ? { ok: false, error: "Speichern nicht möglich." } : { ok: true };
  });
}

export async function setTrainerActive(trainerId: string, active: boolean): Promise<ActionResult> {
  return admin(async (ctx) => {
    if (!z.uuid().safeParse(trainerId).success) return { ok: false, error: "Ungültig." };
    const { data } = await createServiceClient().from("trainers").update({ active }).eq("business_id", ctx.businessId).eq("id", trainerId).select("id");
    return data?.length ? { ok: true } : { ok: false, error: "Nicht gefunden." };
  });
}

const hm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const slotSchema = z
  .object({ trainerId: z.uuid(), weekday: z.coerce.number().int().min(1).max(7), start: hm, end: hm })
  .refine((v) => v.end > v.start, { error: "Ende muss nach dem Beginn liegen." });

export async function addAvailability(input: z.input<typeof slotSchema>): Promise<ActionResult> {
  return admin(async (ctx) => {
    const p = slotSchema.safeParse(input);
    if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Ungültige Zeit." };
    const db = createServiceClient();
    const { data: t } = await db.from("trainers").select("id").eq("business_id", ctx.businessId).eq("id", p.data.trainerId).maybeSingle();
    if (!t) return { ok: false, error: "Trainer·in nicht gefunden." };
    const { error } = await db.from("trainer_availability").insert({
      business_id: ctx.businessId,
      trainer_id: t.id,
      weekday: p.data.weekday,
      start_time: p.data.start,
      end_time: p.data.end,
    });
    return error ? { ok: false, error: "Speichern nicht möglich." } : { ok: true };
  });
}

export async function removeAvailability(id: string): Promise<ActionResult> {
  return admin(async (ctx) => {
    if (!z.uuid().safeParse(id).success) return { ok: false, error: "Ungültig." };
    const { data } = await createServiceClient().from("trainer_availability").delete().eq("business_id", ctx.businessId).eq("id", id).select("id");
    return data?.length ? { ok: true } : { ok: false, error: "Nicht gefunden." };
  });
}
