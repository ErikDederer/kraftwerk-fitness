"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { AuthorizationError, requireStaff } from "@/server/auth/context";
import { rateLimit } from "@/server/rate-limit";
import type { ActionResult } from "./inbox";

export async function cancelAppointment(appointmentId: string): Promise<ActionResult> {
  try {
    const ctx = await requireStaff();
    const id = z.uuid().safeParse(appointmentId);
    if (!id.success) return { ok: false, error: "Ungültiger Termin." };
    if (!rateLimit(`cancel:${ctx.userId}`, 30, 60_000).ok) return { ok: false, error: "Zu viele Aktionen." };
    const { error } = await ctx.db.rpc("staff_cancel_appointment", { p_appointment_id: id.data });
    if (error) return { ok: false, error: "Termin nicht gefunden oder keine Berechtigung." };
    revalidatePath("/kalender");
    revalidatePath("/");
    return { ok: true };
  } catch (e) {
    if (e instanceof AuthorizationError) return { ok: false, error: e.message };
    return { ok: false, error: "Die Aktion konnte nicht ausgeführt werden." };
  }
}
