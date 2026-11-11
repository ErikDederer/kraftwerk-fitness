import "server-only";
import type { AppConfig } from "@/server/config";
import { decryptSecret, encryptSecret, parseEncryptionKey } from "@/server/crypto/secretbox";
import type { Db } from "@/server/supabase/clients";
import { connectorErrorMessage } from "./http";

/**
 * Speicher für Anbindungen je Betrieb. Alle Funktionen erwarten den Service-Client und begrenzen auf businessId.
 * Zugangsdaten werden nur verschlüsselt abgelegt; ohne APP_ENCRYPTION_KEY wird nichts gespeichert.
 */

export type ConnectionStatus = "connected" | "error" | "disconnected";
export type ConnectionRow = {
  provider: string;
  status: ConnectionStatus;
  accountLabel: string | null;
  config: Record<string, unknown>;
  lastSyncAt: string | null;
  lastError: string | null;
  connectedAt: string;
};

const COLUMNS = "provider, status, account_label, config, last_sync_at, last_error, connected_at";

function toRow(r: { provider: string; status: string; account_label: string | null; config: unknown; last_sync_at: string | null; last_error: string | null; connected_at: string }): ConnectionRow {
  return {
    provider: r.provider,
    status: r.status as ConnectionStatus,
    accountLabel: r.account_label,
    config: (r.config ?? {}) as Record<string, unknown>,
    lastSyncAt: r.last_sync_at,
    lastError: r.last_error,
    connectedAt: r.connected_at,
  };
}

export async function listConnections(db: Db, businessId: string): Promise<ConnectionRow[]> {
  const { data, error } = await db.from("connections").select(COLUMNS).eq("business_id", businessId).order("provider");
  if (error) throw new Error("Verbindungen konnten nicht geladen werden");
  return (data ?? []).map(toRow);
}

export async function getConnection(db: Db, businessId: string, provider: string): Promise<ConnectionRow | null> {
  const { data } = await db.from("connections").select(COLUMNS).eq("business_id", businessId).eq("provider", provider).maybeSingle();
  return data ? toRow(data) : null;
}

/** Verbindung anlegen oder ersetzen. `secret` wird als JSON verschlüsselt. */
export async function saveConnection(
  db: Db,
  config: Pick<AppConfig, "encryptionKey">,
  input: { businessId: string; provider: string; secret: Record<string, unknown>; accountLabel?: string | null; config?: Record<string, unknown> },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const key = parseEncryptionKey(config.encryptionKey);
  if (!key) return { ok: false, error: "Verbindungen können gerade nicht gespeichert werden. Bitte melde dich beim Support." };
  const { error } = await db.from("connections").upsert(
    {
      business_id: input.businessId,
      provider: input.provider,
      status: "connected",
      secret_ciphertext: encryptSecret(JSON.stringify(input.secret), key),
      account_label: input.accountLabel?.slice(0, 120) ?? null,
      config: (input.config ?? {}) as never,
      last_error: null,
      connected_at: new Date().toISOString(),
    },
    { onConflict: "business_id,provider" },
  );
  if (error) return { ok: false, error: "Speichern nicht möglich." };
  await db.from("audit_events").insert({ business_id: input.businessId, actor_type: "system", action: "connection.connected", details: { provider: input.provider } });
  return { ok: true };
}

/** Entschlüsselte Zugangsdaten einer aktiven Verbindung (nur serverseitig verwenden, nie protokollieren). */
export async function readConnectionSecret<T extends Record<string, unknown>>(
  db: Db,
  config: Pick<AppConfig, "encryptionKey">,
  businessId: string,
  provider: string,
): Promise<T | null> {
  const key = parseEncryptionKey(config.encryptionKey);
  if (!key) return null;
  const { data } = await db.from("connections").select("secret_ciphertext, status").eq("business_id", businessId).eq("provider", provider).maybeSingle();
  if (!data?.secret_ciphertext || data.status === "disconnected") return null;
  try {
    return JSON.parse(decryptSecret(data.secret_ciphertext, key)) as T;
  } catch {
    return null;
  }
}

/** Zugangsdaten nach einer Erneuerung (z. B. OAuth-Refresh) ersetzen, ohne den Status zu ändern. */
export async function updateConnectionSecret(db: Db, config: Pick<AppConfig, "encryptionKey">, businessId: string, provider: string, secret: Record<string, unknown>) {
  const key = parseEncryptionKey(config.encryptionKey);
  if (!key) return;
  await db.from("connections").update({ secret_ciphertext: encryptSecret(JSON.stringify(secret), key) }).eq("business_id", businessId).eq("provider", provider);
}

export async function markConnectionSynced(db: Db, businessId: string, provider: string, at = new Date()) {
  await db.from("connections").update({ status: "connected", last_sync_at: at.toISOString(), last_error: null }).eq("business_id", businessId).eq("provider", provider).neq("status", "disconnected");
}

/** Fehler als verständlichen Satz ablegen (ohne Antwortinhalte des Anbieters). */
export async function markConnectionError(db: Db, businessId: string, provider: string, error: unknown) {
  await db
    .from("connections")
    .update({ status: "error", last_error: connectorErrorMessage(error) })
    .eq("business_id", businessId)
    .eq("provider", provider)
    .neq("status", "disconnected");
}

/** Trennen: Zugangsdaten sofort löschen, Zeile bleibt als Nachweis mit Status „getrennt“. */
export async function disconnectConnection(db: Db, businessId: string, provider: string) {
  const { data } = await db
    .from("connections")
    .update({ status: "disconnected", secret_ciphertext: null, last_error: null })
    .eq("business_id", businessId)
    .eq("provider", provider)
    .select("id");
  if (data?.length) {
    await db.from("audit_events").insert({ business_id: businessId, actor_type: "system", action: "connection.disconnected", details: { provider } });
  }
  return Boolean(data?.length);
}
