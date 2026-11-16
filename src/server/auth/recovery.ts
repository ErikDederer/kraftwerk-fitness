import "server-only";
import type { Db } from "@/server/supabase/clients";

/** Wie lange nach dem Klick auf den Link ein neues Passwort gesetzt werden darf. */
export const RECOVERY_WINDOW_MS = 15 * 60_000;

type Amr = { method?: string; timestamp?: number };

/**
 * Stammt die Sitzung aus dem Link der E-Mail („Passwort vergessen“) und ist sie frisch?
 * Supabase vermerkt die Anmeldeart im Token (amr): Link mit token_hash → „otp“, PKCE-Link → „recovery“,
 * normale Anmeldung → „password“. Wer nur angemeldet ist, ändert sein Passwort in den Einstellungen (mit dem alten).
 */
export function isFreshRecovery(amr: unknown, now = Date.now()): boolean {
  if (!Array.isArray(amr)) return false;
  return (amr as Amr[]).some(
    (a) => (a.method === "otp" || a.method === "recovery") && typeof a.timestamp === "number" && now - a.timestamp * 1000 <= RECOVERY_WINDOW_MS && a.timestamp * 1000 <= now + 60_000,
  );
}

export async function recoverySessionOk(db: Db, now = Date.now()): Promise<boolean> {
  const { data } = await db.auth.getClaims();
  return isFreshRecovery(data?.claims?.amr, now);
}
