import "server-only";
import type { AppConfig } from "@/server/config";
import type { Db } from "@/server/supabase/clients";
import { createInternalCrm } from "./internal";
import { createMagiclineCrm } from "./magicline";
import type { CrmProvider } from "./types";

export * from "./types";

/** Liefert den im Studio eingestellten CRM-Adapter (studios.crm_provider). */
export async function getCrmProvider(db: Db, config: AppConfig, studioId: string): Promise<CrmProvider> {
  const { data } = await db.from("studios").select("crm_provider").eq("id", studioId).single();
  return crmFor(data?.crm_provider ?? "internal", db, config);
}

export function crmFor(name: string, db: Db, config: AppConfig): CrmProvider {
  if (name === "magicline") {
    return createMagiclineCrm({ baseUrl: config.magicline?.baseUrl, apiKey: config.magicline?.apiKey, isDemo: config.isDemo });
  }
  return createInternalCrm(db);
}
