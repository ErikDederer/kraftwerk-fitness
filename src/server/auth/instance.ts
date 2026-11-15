import "server-only";
import type { AppConfig } from "@/server/config";
import type { Db } from "@/server/supabase/clients";

/**
 * Ein Supabase-Projekt, zwei Instanzen der App: Demo (APP_MODE=demo) und Echtbetrieb (APP_MODE=connected).
 * Wer zu welcher Instanz gehört, entscheidet die Zugehörigkeit zu Demo- bzw. echten Betrieben.
 */
export const DEMO_EMAIL = /@studio-[a-z0-9-]+\.test$/i;

export const LOGIN_DEMO_ACCOUNT_IN_PRODUCTION =
  "Dieses Konto gehört zur öffentlichen Demo und funktioniert hier nicht. Die Demo öffnest du ohne Passwort über „Demo ansehen“.";
export const LOGIN_REAL_ACCOUNT_IN_DEMO = "Hier läuft nur die öffentliche Demo. Melde dich bitte in der App deines Betriebs an.";

export type MembershipKinds = { demo: number; real: number };

export async function membershipKinds(db: Db, userId: string): Promise<MembershipKinds> {
  const { data, error } = await db.from("staff_memberships").select("businesses(is_demo)").eq("user_id", userId).limit(100);
  if (error) throw new Error("Zugehörigkeit konnte nicht geprüft werden");
  const kinds = { demo: 0, real: 0 };
  for (const m of data ?? []) {
    if (m.businesses?.is_demo) kinds.demo++;
    else kinds.real++;
  }
  return kinds;
}

/** Darf sich dieses Konto auf dieser Instanz anmelden? null = ja, sonst der Satz für die Anmeldeseite. */
export function loginProblem(config: Pick<AppConfig, "isDemo">, email: string, kinds: MembershipKinds): string | null {
  if (!config.isDemo) {
    // Echtbetrieb: Demo-Adressen nie, ebenso Konten, die nur zu Demo-Betrieben gehören
    if (DEMO_EMAIL.test(email) || (kinds.demo > 0 && kinds.real === 0)) return LOGIN_DEMO_ACCOUNT_IN_PRODUCTION;
    return null;
  }
  // Demo: Konten echter Betriebe gehören nicht hierher (neue Konten ohne Betrieb dürfen in die Einrichtung)
  if (kinds.real > 0 && kinds.demo === 0) return LOGIN_REAL_ACCOUNT_IN_DEMO;
  return null;
}

/** Welche Betriebe zeigt diese Instanz? Demo nur Demo-Betriebe, Echtbetrieb nie welche. */
export function visibleOnInstance(config: Pick<AppConfig, "isDemo">, isDemoBusiness: boolean | null | undefined): boolean {
  return config.isDemo ? isDemoBusiness === true : isDemoBusiness !== true;
}

/**
 * Passwort vergessen: Wem darf diese Instanz einen Link schicken? Die öffentliche Demo verschickt nie etwas,
 * der Echtbetrieb nie an fiktive Demo-Adressen (die gibt es nicht). Die Antwort an die Person bleibt immer gleich.
 */
export function passwordResetDecision(config: Pick<AppConfig, "isDemo" | "publicDemo">, email: string): "send" | "skip" | "blocked" {
  if (config.publicDemo) return "blocked";
  if (!config.isDemo && DEMO_EMAIL.test(email)) return "skip";
  return "send";
}
