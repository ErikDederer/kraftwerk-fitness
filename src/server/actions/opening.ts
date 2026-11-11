"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { FEDERAL_STATES, parseHoursInput } from "@/domain/opening";
import { AuthorizationError, requireStaff, type StaffContext } from "@/server/auth/context";
import { rateLimit } from "@/server/rate-limit";
import { createServiceClient } from "@/server/supabase/clients";
import type { ActionResult } from "./inbox";

const WEEKDAYS = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];

/** Öffnungszeiten und geschlossene Tage – nur Inhaber·in/Admin (Service-Client nach Rollenprüfung, business-gebunden). */
async function admin(fn: (ctx: StaffContext) => Promise<ActionResult>): Promise<ActionResult> {
  try {
    const ctx = await requireStaff(["owner", "admin"]);
    if (!(await rateLimit(`opening:${ctx.userId}`, 30, 60_000)).ok) return { ok: false, error: "Zu viele Änderungen. Bitte kurz warten." };
    const r = await fn(ctx);
    if (r.ok) revalidatePath("/einstellungen");
    return r;
  } catch (e) {
    if (e instanceof AuthorizationError) return { ok: false, error: e.message };
    return { ok: false, error: "Speichern nicht möglich. Bitte versuch es noch einmal." };
  }
}

const hoursSchema = z.object({
  days: z.array(z.string().max(80)).length(7),
  federalState: z.string().max(2),
  closedOnHolidays: z.boolean(),
});

export async function saveOpeningHours(input: z.input<typeof hoursSchema>): Promise<ActionResult> {
  return admin(async (ctx) => {
    const p = hoursSchema.safeParse(input);
    if (!p.success) return { ok: false, error: "Ungültige Eingabe." };
    const state = p.data.federalState === "" ? null : p.data.federalState;
    if (state !== null && !(state in FEDERAL_STATES)) return { ok: false, error: "Bitte ein Bundesland wählen." };
    const rows: { business_id: string; weekday: number; opens: string; closes: string }[] = [];
    for (const [i, text] of p.data.days.entries()) {
      const parsed = parseHoursInput(text);
      if (!parsed.ok) return { ok: false, error: `${WEEKDAYS[i]}: ${parsed.error}` };
      for (const r of parsed.ranges) rows.push({ business_id: ctx.businessId, weekday: i + 1, opens: r.opens, closes: r.closes });
    }
    const db = createServiceClient();
    const { error: delError } = await db.from("opening_hours").delete().eq("business_id", ctx.businessId);
    if (delError) return { ok: false, error: "Speichern nicht möglich. Bitte versuch es noch einmal." };
    if (rows.length) {
      const { error } = await db.from("opening_hours").insert(rows);
      if (error) return { ok: false, error: "Speichern nicht möglich. Bitte versuch es noch einmal." };
    }
    const { error } = await db.from("businesses").update({ federal_state: state, closed_on_holidays: p.data.closedOnHolidays }).eq("id", ctx.businessId);
    if (error) return { ok: false, error: "Speichern nicht möglich. Bitte versuch es noch einmal." };
    await db.from("audit_events").insert({ business_id: ctx.businessId, actor_type: "staff", actor_user_id: ctx.userId, action: "opening_hours.updated" });
    return { ok: true };
  });
}

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const closureSchema = z
  .object({ from: ymd, to: ymd, label: z.string().trim().max(60) })
  .refine((v) => v.to >= v.from, { error: "Der letzte Tag liegt vor dem ersten." });

export async function addClosure(input: z.input<typeof closureSchema>): Promise<ActionResult> {
  return admin(async (ctx) => {
    const p = closureSchema.safeParse(input);
    if (!p.success) return { ok: false, error: p.error.issues[0]?.message.startsWith("Der letzte") ? p.error.issues[0].message : "Bitte ersten und letzten Tag angeben." };
    const db = createServiceClient();
    const { count } = await db.from("closures").select("id", { count: "exact", head: true }).eq("business_id", ctx.businessId);
    if ((count ?? 0) >= 50) return { ok: false, error: "Höchstens 50 Einträge – entferne zuerst vergangene." };
    const { error } = await db.from("closures").insert({ business_id: ctx.businessId, date_from: p.data.from, date_to: p.data.to, label: p.data.label || "Betriebsferien" });
    return error ? { ok: false, error: "Der Zeitraum darf höchstens ein Jahr lang sein." } : { ok: true };
  });
}

export async function removeClosure(id: string): Promise<ActionResult> {
  return admin(async (ctx) => {
    if (!z.uuid().safeParse(id).success) return { ok: false, error: "Ungültig." };
    const { data } = await createServiceClient().from("closures").delete().eq("business_id", ctx.businessId).eq("id", id).select("id");
    return data?.length ? { ok: true } : { ok: false, error: "Nicht gefunden." };
  });
}
