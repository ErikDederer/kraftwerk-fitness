import "server-only";
import { connectorFetch, type ConnectorErrorKind } from "@/server/connectors/http";

/**
 * Meta Graph API – nur die Aufrufe, die Tresen braucht:
 * - Vorlagen eines WhatsApp-Business-Kontos: GET /{waba-id}/message_templates
 *   (https://developers.facebook.com/docs/graph-api/reference/whats-app-business-account/message_templates/)
 * - Lead aus einer Lead-Anzeige: GET /{leadgen-id}
 *   (https://developers.facebook.com/docs/marketing-api/guides/lead-ads/retrieving/)
 * Das Zugriffstoken geht als Authorization-Header, nie als Teil der Adresse (stünde sonst in Logs).
 */
export type MetaOptions = { token: string; version?: string; fetch?: typeof fetch; sleep?: (ms: number) => Promise<void> };

const BASE = "https://graph.facebook.com";
// Fehlercodes laut „Handling Errors“: 190 = Token ungültig/abgelaufen; 4, 17, 32, 613, 80007, 130429 = Limits
const RATE_CODES = new Set([4, 17, 32, 613, 80007, 130429, 131048, 131056]);

function inspectError(status: number, body: unknown): ConnectorErrorKind | undefined {
  const code = (body as { error?: { code?: number } } | null)?.error?.code;
  if (code === 190 || code === 102) return "auth";
  if (code === 10 || code === 200) return "auth";
  if (code !== undefined && RATE_CODES.has(code)) return "rate_limit";
  return status === 400 && code === undefined ? "client" : undefined;
}

function call<T>(o: MetaOptions, path: string): Promise<T> {
  return connectorFetch<T>({
    provider: "meta",
    url: path.startsWith("https://") ? path : `${BASE}/${o.version ?? "v24.0"}${path}`,
    headers: { Authorization: `Bearer ${o.token}` },
    inspectError,
    fetch: o.fetch,
    sleep: o.sleep,
  });
}

export type MetaTemplate = { name: string; language: string; status: string; category: string };
type Page<T> = { data?: T[]; paging?: { next?: string } };

/** Alle Vorlagen des Kontos (folgt der Seitennavigation, höchstens 10 Seiten). */
export async function listMessageTemplates(o: MetaOptions, wabaId: string): Promise<MetaTemplate[]> {
  if (!/^\d{5,30}$/.test(wabaId)) throw new Error("Ungültige Kontonummer");
  const out: MetaTemplate[] = [];
  let next: string | undefined = `/${wabaId}/message_templates?fields=name,language,status,category&limit=100`;
  for (let page = 0; next && page < 10; page++) {
    const res: Page<MetaTemplate> = await call<Page<MetaTemplate>>(o, next);
    for (const t of res.data ?? []) {
      if (typeof t?.name === "string" && typeof t.language === "string" && typeof t.status === "string") out.push({ name: t.name, language: t.language, status: t.status, category: String(t.category ?? "") });
    }
    // nur Folgeseiten von Meta selbst folgen
    next = res.paging?.next?.startsWith(`${BASE}/`) ? res.paging.next : undefined;
  }
  return out;
}

/** Name des Kontos – zum Prüfen der Zugangsdaten beim Verbinden. */
export async function getWabaName(o: MetaOptions, wabaId: string): Promise<string> {
  if (!/^\d{5,30}$/.test(wabaId)) throw new Error("Ungültige Kontonummer");
  const res = await call<{ name?: string }>(o, `/${wabaId}?fields=name`);
  return String(res.name ?? "").slice(0, 120);
}

export type MetaLead = { id: string; fields: Record<string, string> };

/** Angaben eines Leads; Feldnamen wie im Formular (z. B. full_name, phone_number, eigene Einwilligungsfelder). */
export async function getLead(o: MetaOptions, leadgenId: string): Promise<MetaLead> {
  if (!/^\d{5,30}$/.test(leadgenId)) throw new Error("Ungültige Lead-Kennung");
  const res = await call<{ id?: string; field_data?: { name?: string; values?: unknown[] }[] }>(o, `/${leadgenId}?fields=id,field_data`);
  const fields: Record<string, string> = {};
  for (const f of res.field_data ?? []) {
    if (typeof f?.name === "string" && Array.isArray(f.values) && f.values.length) fields[f.name.toLowerCase()] = String(f.values[0]).slice(0, 300);
  }
  return { id: String(res.id ?? leadgenId), fields };
}

/** Meta-Status → Status in Tresen. Unbekanntes bleibt „eingereicht“ – nie versehentlich „freigegeben“. */
export function mapTemplateStatus(status: string): "approved" | "rejected" | "submitted" {
  const s = status.toUpperCase();
  if (s === "APPROVED") return "approved";
  if (s === "REJECTED" || s === "DISABLED" || s === "PAUSED" || s === "LIMIT_EXCEEDED" || s === "ARCHIVED") return "rejected";
  return "submitted";
}
