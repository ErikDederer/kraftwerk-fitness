import "server-only";
import type { AppConfig } from "@/server/config";
import { getConfigResult } from "@/server/config";
import { applyDemoSeed } from "@/server/demo/apply-seed";
import { DEMO_BUSINESS_ID, DEMO_OWNER_EMAIL } from "@/server/demo/seed-data";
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

/** Entfernt zweite Faktoren aller Demo-Konten – sonst könnte ein Besucher alle anderen aussperren. */
export async function removeSecondFactors(db: Db): Promise<void> {
  const { data: members } = await db.from("staff_memberships").select("user_id").eq("business_id", DEMO_BUSINESS_ID).limit(20);
  for (const m of members ?? []) {
    const { data } = await db.auth.admin.mfa.listFactors({ userId: m.user_id });
    for (const f of data?.factors ?? []) await db.auth.admin.mfa.deleteFactor({ id: f.id, userId: m.user_id });
  }
}

/** E-Mail-Adresse des Demo-Zugangs (Inhaber·in des Demo-Betriebs) – über die Zugehörigkeit, nicht über einen festen Wert. */
export async function demoOwnerEmail(db: Db): Promise<string> {
  const { data } = await db.from("staff_memberships").select("user_id").eq("business_id", DEMO_BUSINESS_ID).eq("role", "owner").limit(1).maybeSingle();
  if (data) {
    const { data: u } = await db.auth.admin.getUserById(data.user_id);
    if (u?.user?.email) return u.user.email;
  }
  return DEMO_OWNER_EMAIL;
}
