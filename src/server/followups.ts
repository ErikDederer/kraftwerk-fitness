import "server-only";
import type { Db } from "@/server/supabase/clients";

/** Text der einen Erinnerung – behauptet bewusst NICHT, dass die Anmeldung fehlt. */
export const REMINDER_TEXT =
  "Hallo, hier ist noch einmal Mia, die digitale Assistentin (KI) von Kraftwerk Fitness. Du hattest dir gestern den Link zur Online-Anmeldung schicken lassen. Falls du dazu Fragen hast, antworte einfach hier. Dies ist die einzige Erinnerung – mit „Stopp“ erhältst du keine weiteren Nachrichten.";

export type FollowupRunResult = { sent: number; cancelled: number; skipped: number; paused: number };

/** Verarbeitet fällige Erinnerungen eines Studios (Prüfungen erfolgen atomar in der Datenbank). */
export async function processDueFollowups(db: Db, studioId: string, now: Date): Promise<FollowupRunResult> {
  const { data, error } = await db.rpc("process_due_followups", {
    p_studio_id: studioId,
    p_now: now.toISOString(),
    p_reminder_text: REMINDER_TEXT,
  });
  if (error) throw new Error("Erinnerungen konnten nicht verarbeitet werden");
  return data as FollowupRunResult;
}
