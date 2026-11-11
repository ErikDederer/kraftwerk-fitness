"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { AuthorizationError, requireStaff } from "@/server/auth/context";
import { rateLimit } from "@/server/rate-limit";
import type { ActionResult } from "./inbox";

export async function cancelBooking(bookingId: string): Promise<ActionResult> {
  try {
    const ctx = await requireStaff();
    const id = z.uuid().safeParse(bookingId);
    if (!id.success) return { ok: false, error: "Ungültige Buchung." };
    if (!(await rateLimit(`cancel:${ctx.userId}`, 30, 60_000)).ok) return { ok: false, error: "Zu viele Aktionen." };
    const { error } = await ctx.db.rpc("staff_cancel_booking", { p_booking_id: id.data });
    if (error) return { ok: false, error: "Buchung nicht gefunden oder keine Berechtigung." };
    revalidatePath("/termine");
    revalidatePath("/");
    return { ok: true };
  } catch (e) {
    if (e instanceof AuthorizationError) return { ok: false, error: e.message };
    return { ok: false, error: "Die Aktion konnte nicht ausgeführt werden." };
  }
}

export async function removeWaitlistEntry(entryId: string): Promise<ActionResult> {
  try {
    const ctx = await requireStaff();
    const id = z.uuid().safeParse(entryId);
    if (!id.success) return { ok: false, error: "Ungültiger Eintrag." };
    if (!(await rateLimit(`waitlist:${ctx.userId}`, 30, 60_000)).ok) return { ok: false, error: "Zu viele Aktionen." };
    const { error } = await ctx.db.rpc("staff_remove_waitlist_entry", { p_entry_id: id.data });
    if (error) return { ok: false, error: "Eintrag nicht gefunden oder keine Berechtigung." };
    revalidatePath("/termine");
    return { ok: true };
  } catch (e) {
    if (e instanceof AuthorizationError) return { ok: false, error: e.message };
    return { ok: false, error: "Die Aktion konnte nicht ausgeführt werden." };
  }
}
