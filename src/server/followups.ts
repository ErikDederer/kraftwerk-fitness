import "server-only";
import { customerTexts, voiceFromBusiness } from "@/domain/voice";
import type { Db } from "@/server/supabase/clients";

export type FollowupRunResult = { sent: number; cancelled: number; skipped: number; paused: number };

/**
 * Verarbeitet fällige Erinnerungen eines Betriebs (Prüfungen erfolgen atomar in der Datenbank).
 * Der Erinnerungstext behauptet bewusst NICHT, dass die Anmeldung fehlt, und folgt der Stimme des Betriebs.
 */
export async function processDueFollowups(db: Db, businessId: string, now: Date): Promise<FollowupRunResult> {
  const { data: business } = await db
    .from("businesses")
    .select("name, assistant_name, address_form")
    .eq("id", businessId)
    .single();
  const { data, error } = await db.rpc("process_due_followups", {
    p_business_id: businessId,
    p_now: now.toISOString(),
    p_reminder_text: customerTexts(voiceFromBusiness(business)).reminder,
  });
  if (error) throw new Error("Erinnerungen konnten nicht verarbeitet werden");
  return data as FollowupRunResult;
}
