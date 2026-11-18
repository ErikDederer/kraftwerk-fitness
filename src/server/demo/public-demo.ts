import "server-only";
import type { AppConfig } from "@/server/config";
import { getConfigResult } from "@/server/config";
import { applyDemoSeed } from "@/server/demo/apply-seed";
import { DEMO_BUSINESS_ID, DEMO_OWNER_EMAIL, DEMO_STAFF } from "@/server/demo/seed-data";
import { log } from "@/server/log";
import type { Db } from "@/server/supabase/clients";

/**
 * Öffentliche Demo (PUBLIC_DEMO=true): Jede·r kann sie ohne Passwort ansehen. Deshalb gilt:
 * - Aktionen, die nach außen wirken, Konten verändern oder echte Daten aufnehmen, sind gesperrt.
 * - Die Demo-Daten werden stündlich zurückgesetzt (beim nächsten Zugang, nicht per Zeitplan).
 */
export const PUBLIC_DEMO_RESET_MS = 60 * 60 * 1000;
export const PUBLIC_DEMO_BLOCKED = "Das ist in der öffentlichen Demo ausgeschaltet. In deinem eigenen Betrieb steht es dir zur Verfügung.";

export function isPublicDemo(config?: Pick<AppConfig, "publicDemo">): boolean {
  if (config) return Boolean(config.publicDemo);
  const result = getConfigResult();
  return result.ok && Boolean(result.config.publicDemo);
}

/** Für Server Actions: liefert die Absage, wenn die Aktion in der öffentlichen Demo gesperrt ist – sonst null. */
export function publicDemoBlock(config?: Pick<AppConfig, "publicDemo">): { ok: false; error: string } | null {
  return isPublicDemo(config) ? { ok: false, error: PUBLIC_DEMO_BLOCKED } : null;
}

let running: Promise<boolean> | null = null;

/**
 * Setzt die Demo zurück, wenn der letzte Reset länger als eine Stunde her ist. Parallele Aufrufe teilen
 * sich einen Lauf. Dabei werden auch Passwort und zweite Faktoren der Demo-Konten wiederhergestellt bzw.
 * entfernt – falls jemand sie über die Schnittstelle von Supabase verändert hat.
 */
export async function resetPublicDemoIfDue(db: Db, config: Pick<AppConfig, "publicDemo">, now = new Date()): Promise<boolean> {
  if (!config.publicDemo) return false;
  if (running) return running;
  running = (async () => {
    try {
      const { data: last } = await db
        .from("audit_events")
        .select("created_at")
        .eq("business_id", DEMO_BUSINESS_ID)
        .eq("action", "demo.seeded")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (last && now.getTime() - new Date(last.created_at).getTime() < PUBLIC_DEMO_RESET_MS) return false;
      await applyDemoSeed(db as never, { now, staffPassword: config.publicDemo?.staffPassword });
      await removeSecondFactors(db);
      log.info("public_demo.reset");
      return true;
    } catch (e) {
      log.error("public_demo.reset_failed", { error: e instanceof Error ? e : new Error("unbekannt") });
      return false;
    } finally {
      running = null;
    }
  })();
  return running;
}

/** Konten des Demo-Teams: über die Zugehörigkeit zu den Demo-Betrieben gefunden – nicht über die E-Mail, die sich ändern ließe. */
async function demoStaffAccounts(db: Db): Promise<{ userId: string; email: string }[]> {
  const businessIds = [...new Set(DEMO_STAFF.flatMap((s) => s.businesses))];
  const { data: members } = await db.from("staff_memberships").select("user_id, display_name").in("business_id", businessIds).limit(50);
  const byName = new Map(DEMO_STAFF.map((s) => [s.displayName, s.email]));
  const seen = new Map<string, string>();
  for (const m of members ?? []) {
    const email = byName.get(m.display_name ?? "");
    if (email && !seen.has(m.user_id)) seen.set(m.user_id, email);
  }
  return [...seen].map(([userId, email]) => ({ userId, email }));
}

/** Entfernt zweite Faktoren aller Demo-Konten – sonst könnte ein Besucher alle anderen aussperren. */
export async function removeSecondFactors(db: Db): Promise<void> {
  for (const { userId } of await demoStaffAccounts(db)) {
    const { data } = await db.auth.admin.mfa.listFactors({ userId });
    for (const f of data?.factors ?? []) await db.auth.admin.mfa.deleteFactor({ id: f.id, userId });
  }
}

/**
 * Stellt die E-Mail-Adressen der Demo-Konten wieder her. Die App lässt sie in der öffentlichen Demo nicht ändern,
 * die Auth-Schnittstelle von Supabase mit einem gültigen Token aber schon – das wird hier vor jedem Zugang rückgängig gemacht.
 * Liefert die Zahl der korrigierten Konten.
 */
export async function restoreDemoEmails(db: Db): Promise<number> {
  let fixed = 0;
  for (const { userId, email } of await demoStaffAccounts(db)) {
    const { data } = await db.auth.admin.getUserById(userId);
    const user = data?.user;
    if (!user) continue;
    // Auch eine angefangene Änderung (Bestätigung ausstehend) zählt
    if (user.email?.toLowerCase() !== email || (user as { new_email?: string | null }).new_email) {
      const { error } = await db.auth.admin.updateUserById(userId, { email, email_confirm: true });
      if (error) throw new Error("Demo-Konto konnte nicht wiederhergestellt werden");
      fixed++;
    }
  }
  if (fixed) log.warn("public_demo.email_restored", { count: fixed });
  return fixed;
}

/** Vor dem Zugang mit einem Klick: Konten in den Ausgangszustand (E-Mail, keine zweiten Faktoren). */
export async function secureDemoAccounts(db: Db): Promise<void> {
  await restoreDemoEmails(db);
  await removeSecondFactors(db);
}

/** E-Mail-Adresse des Demo-Zugangs – fest; restoreDemoEmails stellt sie vorher wieder her. */
export async function demoOwnerEmail(): Promise<string> {
  return DEMO_OWNER_EMAIL;
}
