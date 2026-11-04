import "server-only";
import { customerTexts, voiceFromStudio } from "@/domain/voice";
import type { Db } from "@/server/supabase/clients";

export type FollowupRunResult = { sent: number; cancelled: number; skipped: number; paused: number };

/**
 * Verarbeitet fällige Erinnerungen eines Studios (Prüfungen erfolgen atomar in der Datenbank).
 * Der Erinnerungstext behauptet bewusst NICHT, dass die Anmeldung fehlt, und folgt der Stimme des Studios.
 */
export async function processDueFollowups(db: Db, studioId: string, now: Date): Promise<FollowupRunResult> {
  const { data: studio } = await db
    .from("studios")
    .select("name, assistant_name, address_form")
    .eq("id", studioId)
    .single();
  const { data, error } = await db.rpc("process_due_followups", {
    p_studio_id: studioId,
    p_now: now.toISOString(),
    p_reminder_text: customerTexts(voiceFromStudio(studio)).reminder,
  });
  if (error) throw new Error("Erinnerungen konnten nicht verarbeitet werden");
  return data as FollowupRunResult;
}
