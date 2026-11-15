import { scoped, type BusinessScope } from "@/server/business-scope";
import "server-only";
import type { AppConfig } from "@/server/config";
import { connectorErrorMessage } from "@/server/connectors/http";
import { markConnectionError, markConnectionSynced, readConnectionSecret } from "@/server/connectors/store";
import { log } from "@/server/log";
import type { Db } from "@/server/supabase/clients";
import { listMessageTemplates, mapTemplateStatus, type MetaOptions } from "./graph";

export type MetaSecret = { accessToken: string };
export type MetaSync = { updated: number; unchanged: number; unknown: number };

/**
 * Übernimmt den Freigabe-Status der Vorlagen eines Betriebs aus Meta (Abgleich über Name und Sprache).
 * Vorlagen, die es bei Meta nicht (mehr) gibt, gelten nicht als freigegeben.
 */
export async function syncTemplatesForBusiness(db: Db, config: AppConfig, businessId: string, opts: Partial<MetaOptions> = {}): Promise<MetaSync> {
  const { data: conn } = await db.from("connections").select("config").eq("business_id", businessId).eq("provider", "meta").eq("status", "connected").maybeSingle();
  const wabaId = String((conn?.config as { wabaId?: string } | null)?.wabaId ?? "");
  const secret = await readConnectionSecret<MetaSecret>(db, config, businessId, "meta");
  if (!conn || !wabaId || !secret?.accessToken) return { updated: 0, unchanged: 0, unknown: 0 };

  const remote = await listMessageTemplates({ token: secret.accessToken, version: config.meta?.graphVersion, ...opts }, wabaId);
  const byKey = new Map(remote.map((t) => [`${t.name}|${t.language}`, t]));
  const { data: local } = await db.from("message_templates").select("id, name, language, status").eq("business_id", businessId).limit(500);
  const result: MetaSync = { updated: 0, unchanged: 0, unknown: 0 };
  const now = new Date().toISOString();
  for (const t of local ?? []) {
    // Meta führt Sprachen als „de“ oder „de_DE“ – beide Schreibweisen zulassen
    const hit = byKey.get(`${t.name}|${t.language}`) ?? remote.find((r) => r.name === t.name && r.language.split("_")[0] === t.language.split("_")[0]);
    const next = hit ? mapTemplateStatus(hit.status) : t.status === "approved" ? "submitted" : t.status;
    if (!hit) result.unknown++;
    if (next !== t.status) {
      await db.from("message_templates").update({ status: next, synced_at: now }).eq("id", t.id).eq("business_id", businessId);
      result.updated++;
    } else {
      if (hit) await db.from("message_templates").update({ synced_at: now }).eq("id", t.id).eq("business_id", businessId);
      result.unchanged++;
    }
  }
  await markConnectionSynced(db, businessId, "meta");
  return result;
}

/** Scheduler: alle verbundenen Betriebe; ein Fehler bei einem Betrieb hält die anderen nicht auf. */
export async function syncAllTemplates(db: Db, config: AppConfig, opts: Partial<MetaOptions> = {}, scope?: BusinessScope | null): Promise<Record<string, number>> {
  const { data } = await scoped(db.from("connections").select("business_id").eq("provider", "meta").eq("status", "connected"), scope).limit(1000);
  const total = { businesses: data?.length ?? 0, updated: 0, failed: 0 };
  for (const c of data ?? []) {
    try {
      total.updated += (await syncTemplatesForBusiness(db, config, c.business_id, opts)).updated;
    } catch (e) {
      total.failed++;
      await markConnectionError(db, c.business_id, "meta", e);
      log.warn("meta.template_sync_failed", { reason: connectorErrorMessage(e) });
    }
  }
  return total;
}
