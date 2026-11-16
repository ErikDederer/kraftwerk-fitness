import "server-only";
import { headers } from "next/headers";

/**
 * IP-Adresse der anfragenden Person – nur aus der Kopfzeile des EIGENEN Proxys (TRUSTED_PROXY_HEADER).
 * - cf-connecting-ip / true-client-ip / x-real-ip: ein Wert, gesetzt vom Proxy (nicht vom Browser übernommen)
 * - x-forwarded-for (Standard, z. B. Caddy oder Render): der LETZTE Eintrag – den hat der nächstgelegene Proxy
 *   angehängt; frühere Einträge kann der Browser selbst mitschicken und fälschen.
 * Ungültiges ergibt "unbekannt" – Rate-Limits greifen dann gemeinsam für alle ohne Adresse.
 */
export const TRUSTED_PROXY_HEADERS = ["x-forwarded-for", "cf-connecting-ip", "true-client-ip", "x-real-ip"] as const;
export type TrustedProxyHeader = (typeof TRUSTED_PROXY_HEADERS)[number];

const IP = /^(?:\d{1,3}(?:\.\d{1,3}){3}|[0-9a-f:.]{2,45})$/i;

export function clientIpFrom(get: (name: string) => string | null, mode: TrustedProxyHeader = "x-forwarded-for"): string {
  const raw = get(mode);
  if (!raw) return "unbekannt";
  const value = mode === "x-forwarded-for" ? raw.split(",").map((s) => s.trim()).filter(Boolean).at(-1) ?? "" : raw.trim();
  return IP.test(value) ? value.toLowerCase() : "unbekannt";
}

export function trustedProxyHeader(): TrustedProxyHeader {
  const v = process.env.TRUSTED_PROXY_HEADER?.toLowerCase();
  return (TRUSTED_PROXY_HEADERS as readonly string[]).includes(v ?? "") ? (v as TrustedProxyHeader) : "x-forwarded-for";
}

/**
 * Zum Prüfen der Einstellung (in der Demo über /api/health): aus welcher Kopfzeile die Adresse kommt,
 * ob dort eine gültige Adresse stand und wie viele Einträge x-forwarded-for hatte – nie die Adresse selbst.
 */
export type ClientIpInfo = { header: TrustedProxyHeader; configured: boolean; recognized: boolean; forwarded_for_entries: number };

export function clientIpInfo(get: (name: string) => string | null, mode: TrustedProxyHeader = trustedProxyHeader()): ClientIpInfo {
  const xff = get("x-forwarded-for");
  return {
    header: mode,
    configured: Boolean(process.env.TRUSTED_PROXY_HEADER),
    recognized: clientIpFrom(get, mode) !== "unbekannt",
    forwarded_for_entries: xff ? xff.split(",").filter((s) => s.trim()).length : 0,
  };
}

/** Für Server Actions und Route Handler. */
export async function clientIp(): Promise<string> {
  const h = await headers();
  return clientIpFrom((name) => h.get(name), trustedProxyHeader());
}
