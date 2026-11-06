import "server-only";
import { sha256Hex } from "@/server/crypto/secretbox";
import type { Db } from "@/server/supabase/clients";

export type McpPrincipal = { tokenId: string; businessId: string; name: string; scopes: ("read" | "write")[] };

export const MCP_TOKEN_PREFIX = "tr_mcp_";

/** Bearer-Token → Betrieb (nur Hash-Vergleich, widerrufene Tokens ausgeschlossen). */
export async function authenticateMcp(db: Db, authorization: string | null): Promise<McpPrincipal | null> {
  if (!authorization?.startsWith("Bearer ")) return null;
  const token = authorization.slice(7).trim();
  if (!token.startsWith(MCP_TOKEN_PREFIX) || token.length > 120) return null;
  const { data } = await db
    .from("mcp_tokens")
    .select("id, business_id, name, scopes, revoked_at, last_used_at")
    .eq("token_hash", sha256Hex(token))
    .maybeSingle();
  if (!data || data.revoked_at) return null;
  // Nutzung höchstens einmal pro Minute festhalten
  if (!data.last_used_at || Date.now() - new Date(data.last_used_at).getTime() > 60_000) {
    await db.from("mcp_tokens").update({ last_used_at: new Date().toISOString() }).eq("id", data.id);
  }
  return {
    tokenId: data.id,
    businessId: data.business_id,
    name: data.name,
    scopes: data.scopes.filter((s): s is "read" | "write" => s === "read" || s === "write"),
  };
}
