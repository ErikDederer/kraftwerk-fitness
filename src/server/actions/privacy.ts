"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { AuthorizationError, requireStaff } from "@/server/auth/context";
import { rateLimit } from "@/server/rate-limit";
import { createServiceClient } from "@/server/supabase/clients";
import type { ActionResult } from "./inbox";

function fail(e: unknown): { ok: false; error: string } {
  if (e instanceof AuthorizationError) return { ok: false, error: e.message };
  return { ok: false, error: "Die Aktion konnte nicht ausgeführt werden." };
}

/** Datenexport eines Kontakts als JSON (nur Inhaber·in/Admin, protokolliert). */
export async function exportContact(contactId: string): Promise<ActionResult<{ filename: string; json: string }>> {
  try {
    const ctx = await requireStaff(["owner", "admin"]);
    const id = z.uuid().safeParse(contactId);
    if (!id.success) return { ok: false, error: "Ungültiger Kontakt." };
    if (!rateLimit(`export:${ctx.userId}`, 20, 60_000).ok) return { ok: false, error: "Zu viele Exporte." };
    const { data, error } = await ctx.db.rpc("staff_export_contact", { p_contact_id: id.data });
    if (error) return { ok: false, error: "Kontakt nicht gefunden oder keine Berechtigung." };
    return { ok: true, data: { filename: `kontakt-${id.data}.json`, json: JSON.stringify(data, null, 2) } };
  } catch (e) {
    return fail(e);
  }
}

/** Anonymisierung (nur Inhaber·in/Admin). Erfordert die Eingabe des Anzeigenamens als Bestätigung. */
export async function anonymizeContact(input: { contactId: string; confirmName: string }): Promise<ActionResult> {
  try {
    const ctx = await requireStaff(["owner", "admin"]);
    const id = z.uuid().safeParse(input.contactId);
    if (!id.success) return { ok: false, error: "Ungültiger Kontakt." };
    const { data: contact } = await ctx.db.from("contacts").select("display_name").eq("studio_id", ctx.studioId).eq("id", id.data).maybeSingle();
    if (!contact) return { ok: false, error: "Kontakt nicht gefunden." };
    if (input.confirmName.trim() !== contact.display_name) return { ok: false, error: "Der eingegebene Name stimmt nicht überein." };
    const { error } = await ctx.db.rpc("staff_anonymize_contact", { p_contact_id: id.data });
    if (error) return { ok: false, error: "Anonymisierung nicht möglich." };
    for (const p of ["/datenschutz", "/nachrichten", "/kalender", "/mitgliedschaften", "/"]) revalidatePath(p);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** Widerspruch durch das Team erfassen (z. B. telefonisch). */
export async function revokePermission(input: { contactId: string; kind: "followup" | "marketing" }): Promise<ActionResult> {
  try {
    const ctx = await requireStaff();
    const parsed = z.object({ contactId: z.uuid(), kind: z.enum(["followup", "marketing"]) }).safeParse(input);
    if (!parsed.success) return { ok: false, error: "Ungültige Eingabe." };
    const { error } = await ctx.db.rpc("staff_revoke_permission", { p_contact_id: parsed.data.contactId, p_kind: parsed.data.kind });
    if (error) return { ok: false, error: "Kontakt nicht gefunden." };
    revalidatePath("/nachrichten");
    revalidatePath("/mitgliedschaften");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function setRetention(days: number | null): Promise<ActionResult> {
  try {
    const ctx = await requireStaff(["owner", "admin"]);
    const parsed = z.number().int().min(1).max(3650).nullable().safeParse(days);
    if (!parsed.success) return { ok: false, error: "Bitte 1 bis 3650 Tage angeben oder leer lassen." };
    const { data, error } = await ctx.db.from("studios").update({ retention_days_closed_conversations: parsed.data }).eq("id", ctx.studioId).select("id");
    if (error || !data?.length) return { ok: false, error: "Speichern nicht möglich." };
    revalidatePath("/datenschutz");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** Wendet die festgelegte Frist sofort an (später als geplanter Job). */
export async function applyRetentionNow(): Promise<ActionResult<{ messages: number }>> {
  try {
    const ctx = await requireStaff(["owner", "admin"]);
    const { data, error } = await createServiceClient().rpc("apply_retention", { p_studio_id: ctx.studioId, p_now: new Date().toISOString() });
    if (error) return { ok: false, error: "Aufbewahrung konnte nicht angewendet werden." };
    revalidatePath("/datenschutz");
    return { ok: true, data: { messages: data ?? 0 } };
  } catch (e) {
    return fail(e);
  }
}
