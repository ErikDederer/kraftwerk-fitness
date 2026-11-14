"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { AuthorizationError, requireStaff, type StaffContext } from "@/server/auth/context";
import { rateLimit } from "@/server/rate-limit";
import { createServiceClient } from "@/server/supabase/clients";
import type { ActionResult } from "./inbox";

/** Ressourcen (Mitarbeitende, Tische, Räume …) und Wochenzeiten – nur Inhaber·in/Admin (Service-Client nach Rollenprüfung, business-gebunden). */
async function admin(fn: (ctx: StaffContext) => Promise<ActionResult>): Promise<ActionResult> {
  try {
    const ctx = await requireStaff(["owner", "admin"]);
    if (!(await rateLimit(`schedule:${ctx.userId}`, 60, 60_000)).ok) return { ok: false, error: "Zu viele Änderungen." };
    const r = await fn(ctx);
    if (r.ok) {
      revalidatePath("/assistentin");
      revalidatePath("/termine");
      revalidatePath("/ressourcen");
    }
    return r;
  } catch (e) {
    if (e instanceof AuthorizationError) return { ok: false, error: e.message };
    return { ok: false, error: "Speichern nicht möglich." };
  }
}

const COLORS = ["emerald", "sky", "violet", "amber", "rose", "teal"] as const;

const resourceSchema = z.object({
  name: z.string().trim().min(1, { error: "Bitte einen Namen angeben." }).max(80),
  capacity: z.coerce.number().int().min(1, { error: "Mindestens 1 Platz." }).max(500),
});

/** Neue Ressource; Art und „geteilt“ übernimmt sie von den bestehenden (bzw. dem Branchenpaket). */
export async function addResource(input: { name: string; capacity?: number }): Promise<ActionResult> {
  return admin(async (ctx) => {
    const p = resourceSchema.safeParse({ name: input.name, capacity: input.capacity ?? 1 });
    if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Ungültig." };
    const db = createServiceClient();
    const { data: existing } = await db.from("resources").select("kind, shared").eq("business_id", ctx.businessId).order("sort").limit(1);
    const template = existing?.[0] ?? ctx.branch.resources[0] ?? { kind: "staff", shared: false };
    const { count } = await db.from("resources").select("id", { count: "exact", head: true }).eq("business_id", ctx.businessId);
    const { error } = await db.from("resources").insert({
      business_id: ctx.businessId,
      name: p.data.name,
      capacity: p.data.capacity,
      kind: template.kind,
      shared: template.shared,
      sort: count ?? 0,
      color: COLORS[(count ?? 0) % COLORS.length],
    });
    return error ? { ok: false, error: "Speichern nicht möglich." } : { ok: true };
  });
}

export async function updateResourceCapacity(resourceId: string, capacity: number): Promise<ActionResult> {
  return admin(async (ctx) => {
    const c = z.coerce.number().int().min(1).max(500).safeParse(capacity);
    if (!z.uuid().safeParse(resourceId).success || !c.success) return { ok: false, error: "Ungültig." };
    const { data } = await createServiceClient().from("resources").update({ capacity: c.data }).eq("business_id", ctx.businessId).eq("id", resourceId).select("id");
    return data?.length ? { ok: true } : { ok: false, error: "Nicht gefunden." };
  });
}

export async function setResourceActive(resourceId: string, active: boolean): Promise<ActionResult> {
  return admin(async (ctx) => {
    if (!z.uuid().safeParse(resourceId).success) return { ok: false, error: "Ungültig." };
    const { data } = await createServiceClient().from("resources").update({ active }).eq("business_id", ctx.businessId).eq("id", resourceId).select("id");
    return data?.length ? { ok: true } : { ok: false, error: "Nicht gefunden." };
  });
}

const hm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const slotSchema = z
  .object({ resourceId: z.uuid(), weekday: z.coerce.number().int().min(1).max(7), start: hm, end: hm })
  .refine((v) => v.end > v.start, { error: "Ende muss nach dem Beginn liegen." });

export async function addAvailability(input: z.input<typeof slotSchema>): Promise<ActionResult> {
  return admin(async (ctx) => {
    const p = slotSchema.safeParse(input);
    if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Ungültige Zeit." };
    const db = createServiceClient();
    const { data: t } = await db.from("resources").select("id").eq("business_id", ctx.businessId).eq("id", p.data.resourceId).maybeSingle();
    if (!t) return { ok: false, error: "Nicht gefunden." };
    const { error } = await db.from("availability").insert({
      business_id: ctx.businessId,
      resource_id: t.id,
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
    const { data } = await createServiceClient().from("availability").delete().eq("business_id", ctx.businessId).eq("id", id).select("id");
    return data?.length ? { ok: true } : { ok: false, error: "Nicht gefunden." };
  });
}
