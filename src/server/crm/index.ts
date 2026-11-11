import "server-only";
import type { AppConfig } from "@/server/config";
import type { Db } from "@/server/supabase/clients";
import { createInternalCrm } from "./internal";
import { createMagiclineCrm } from "./magicline";
import type { CrmProvider } from "./types";

export * from "./types";

/** Liefert den im Betrieb eingestellten CRM-Adapter (businesses.crm_provider). */
export async function getCrmProvider(db: Db, config: AppConfig, businessId: string): Promise<CrmProvider> {
  const { data } = await db.from("businesses").select("crm_provider").eq("id", businessId).single();
  return crmFor(data?.crm_provider ?? "internal", db, config);
}

export function crmFor(name: string, db: Db, config: AppConfig): CrmProvider {
  if (name === "magicline") {
    return createMagiclineCrm({ baseUrl: config.magicline?.baseUrl, apiKey: config.magicline?.apiKey, isDemo: config.isDemo });
  }
  return createInternalCrm(db, config);
}
