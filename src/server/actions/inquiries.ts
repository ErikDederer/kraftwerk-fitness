"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { isInquiryStatus } from "@/domain/leads";
import { AuthorizationError, requireStaff } from "@/server/auth/context";
import { rateLimit } from "@/server/rate-limit";
import type { ActionResult } from "./inbox";

/** Status einer Anfrage ändern (Team des Betriebs; geprüft in der RPC, protokolliert im Audit-Log). */
export async function setInquiryStatus(inquiryId: string, status: string): Promise<ActionResult> {
  try {
    const ctx = await requireStaff();
    const id = z.uuid().safeParse(inquiryId);
    if (!id.success || !isInquiryStatus(status)) return { ok: false, error: "Ungültige Anfrage." };
    if (!(await rateLimit(`inquiry:${ctx.userId}`, 60, 60_000)).ok) return { ok: false, error: "Zu viele Aktionen – bitte kurz warten." };
    const { error } = await ctx.db.rpc("staff_set_inquiry_status", { p_inquiry_id: id.data, p_status: status });
    if (error) return { ok: false, error: "Anfrage nicht gefunden oder keine Berechtigung." };
    revalidatePath("/termine");
    revalidatePath("/start");
    return { ok: true };
  } catch (e) {
    if (e instanceof AuthorizationError) return { ok: false, error: e.message };
    return { ok: false, error: "Das hat nicht geklappt. Bitte versuch es noch einmal." };
  }
}
