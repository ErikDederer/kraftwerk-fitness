import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { AppConfig } from "@/server/config";
import { markConnectionError, readConnectionSecret } from "@/server/connectors/store";
import { log } from "@/server/log";
import type { Db } from "@/server/supabase/clients";
import { getLead, type MetaOptions } from "./graph";
import type { MetaSecret } from "./templates";

export const MAX_META_WEBHOOK_BYTES = 256 * 1024;

/** Signatur der Meta-Webhooks: `X-Hub-Signature-256: sha256=<HMAC des Rohtexts mit dem App-Geheimnis>`. */
export function verifyMetaSignature(rawBody: string, header: string | null, appSecret: string): boolean {
  if (!header?.startsWith("sha256=")) return false;
  const given = Buffer.from(header.slice(7), "hex");
  const expected = createHmac("sha256", appSecret).update(rawBody, "utf8").digest();
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Telefonnummer aus dem Formular → E.164 (deutsche Nummern mit 0 werden zu +49). Ungültiges → null. */
export function normalizeLeadPhone(raw: string | undefined): string | null {
  if (!raw) return null;
  let p = raw.replace(/[\s()/.-]/g, "");
  if (p.startsWith("00")) p = `+${p.slice(2)}`;
  else if (p.startsWith("0")) p = `+49${p.slice(1)}`;
  else if (!p.startsWith("+")) p = `+${p}`;
  return /^\+[1-9][0-9]{6,14}$/.test(p) ? p : null;
}

const CONSENT_KEY = /(einwilligung|consent|whatsapp|werbung|marketing|kontakt_erlaubnis|opt[_-]?in)/i;
const YES = /^(ja|yes|true|1|einverstanden|ich stimme zu|i agree|zugestimmt)$/i;

/**
 * Einwilligung in Werbung nur, wenn das Formular ein eigenes Einwilligungsfeld hat UND es bejaht wurde.
 * Das bloße Absenden eines Lead-Formulars ist keine Einwilligung in WhatsApp-Werbung.
 */
export function leadConsent(fields: Record<string, string>): { granted: boolean; note: string } {
  for (const [key, value] of Object.entries(fields)) {
    if (CONSENT_KEY.test(key) && YES.test(value.trim())) return { granted: true, note: `Lead-Formular, Feld „${key.slice(0, 60)}“` };
  }
  return { granted: false, note: "" };
}

type LeadChange = { leadgenId: string; pageId: string };

/** Liest die Lead-Ereignisse aus dem Webhook (Objekt „page“, Feld „leadgen“). */
export function parseLeadgenWebhook(body: unknown): LeadChange[] {
  const b = body as { object?: string; entry?: { changes?: { field?: string; value?: { leadgen_id?: unknown; page_id?: unknown } }[] }[] } | null;
  if (b?.object !== "page") return [];
  const out: LeadChange[] = [];
  for (const e of b.entry ?? []) {
    for (const c of e.changes ?? []) {
      const id = String(c.value?.leadgen_id ?? "");
      const page = String(c.value?.page_id ?? "");
      if (c.field === "leadgen" && /^\d{5,30}$/.test(id) && /^\d{5,30}$/.test(page)) out.push({ leadgenId: id, pageId: page });
    }
  }
  return out.slice(0, 50);
}

export type LeadResult = { received: number; created: number; updated: number; duplicate: number; skipped: number; failed: number };

/**
 * Verarbeitet Lead-Ereignisse: Seite → Betrieb, Angaben bei Meta abholen, Kontakt anlegen.
 * Werbung an den Kontakt ist danach nur möglich, wenn die Einwilligung aus dem Formular vorliegt –
 * versendet wird hier nichts.
 */
export async function processLeadgenWebhook(db: Db, config: AppConfig, body: unknown, opts: Partial<MetaOptions> = {}): Promise<LeadResult> {
  const changes = parseLeadgenWebhook(body);
  const result: LeadResult = { received: changes.length, created: 0, updated: 0, duplicate: 0, skipped: 0, failed: 0 };
  for (const change of changes) {
    const { data: conn } = await db.from("connections").select("business_id").eq("provider", "meta").eq("status", "connected").eq("config->>pageId", change.pageId).limit(1).maybeSingle();
    if (!conn) {
      result.skipped++;
      continue;
    }
    const { data: seen } = await db.from("meta_lead_events").select("id").eq("business_id", conn.business_id).eq("leadgen_id", change.leadgenId).maybeSingle();
    if (seen) {
      result.duplicate++;
      continue;
    }
    try {
      const secret = await readConnectionSecret<MetaSecret>(db, config, conn.business_id, "meta");
      if (!secret?.accessToken) {
        result.skipped++;
        continue;
      }
      const lead = await getLead({ token: secret.accessToken, version: config.meta?.graphVersion, ...opts }, change.leadgenId);
      const name = lead.fields.full_name ?? [lead.fields.first_name, lead.fields.last_name].filter(Boolean).join(" ");
      const consent = leadConsent(lead.fields);
      const { data, error } = await db.rpc("record_lead_ad", {
        p_business_id: conn.business_id,
        p_leadgen_id: change.leadgenId,
        p_name: name ?? "",
        p_phone: (normalizeLeadPhone(lead.fields.phone_number ?? lead.fields.phone) ?? null) as never,
        p_consent: consent.granted,
        p_consent_note: consent.note,
      });
      if (error) throw new Error("Lead konnte nicht gespeichert werden");
      const outcome = data?.[0]?.outcome;
      if (outcome === "created") result.created++;
      else if (outcome === "updated") result.updated++;
      else if (outcome === "duplicate") result.duplicate++;
      else result.skipped++;
    } catch (e) {
      result.failed++;
      await markConnectionError(db, conn.business_id, "meta", e);
      log.warn("meta.lead_failed", { error: e instanceof Error ? e : new Error("unbekannt") });
    }
  }
  return result;
}
