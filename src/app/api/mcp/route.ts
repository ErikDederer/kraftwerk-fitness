import type { NextRequest } from "next/server";
import { defaultClientFactory } from "@/server/chatwoot/links";
import { getConfigResult } from "@/server/config";
import { authenticateMcp } from "@/server/mcp/auth";
import { handleMcpMessage, type JsonRpcResponse } from "@/server/mcp/protocol";
import { rateLimit } from "@/server/rate-limit";
import { createServiceClient } from "@/server/supabase/clients";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_BODY = 256_000;

function unauthorized() {
  return Response.json(
    { jsonrpc: "2.0", id: null, error: { code: -32001, message: "Nicht autorisiert" } },
    { status: 401, headers: { "WWW-Authenticate": 'Bearer realm="tresen-mcp"' } },
  );
}

/**
 * MCP-Endpunkt (Streamable HTTP, zustandslos). Auth: „Authorization: Bearer tr_mcp_…“ (Token pro Betrieb,
 * in der Verwaltung unter „Kanäle“ erzeugt). Der Betrieb ergibt sich ausschließlich aus dem Token.
 */
export async function POST(request: NextRequest) {
  const cfg = getConfigResult();
  if (!cfg.ok) return Response.json({ error: "Nicht konfiguriert" }, { status: 503 });
  const origin = request.headers.get("origin");
  // Schutz vor DNS-Rebinding/Browser-Zugriffen: fremde Origins ablehnen
  if (origin && origin !== new URL(cfg.config.baseUrl).origin) return Response.json({ error: "Origin nicht erlaubt" }, { status: 403 });

  const db = createServiceClient();
  const principal = await authenticateMcp(db, request.headers.get("authorization"));
  if (!principal) return unauthorized();
  if (!(await rateLimit(`mcp:${principal.tokenId}`, 120, 60_000)).ok) {
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32002, message: "Zu viele Anfragen" } }, { status: 429 });
  }

  const raw = await request.text();
  if (raw.length > MAX_BODY) return Response.json({ error: "Zu groß" }, { status: 413 });
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, { status: 400 });
  }

  const ctx = {
    db,
    config: cfg.config,
    businessId: principal.businessId,
    scopes: principal.scopes,
    clientFactory: defaultClientFactory(cfg.config),
    now: new Date(),
    actor: `mcp:${principal.name}`,
  };
  const messages = Array.isArray(body) ? body.slice(0, 20) : [body];
  const responses = (await Promise.all(messages.map((m) => handleMcpMessage(ctx, m)))).filter((r): r is JsonRpcResponse => r !== null);
  if (responses.length === 0) return new Response(null, { status: 202 });
  return Response.json(Array.isArray(body) ? responses : responses[0], { headers: { "Cache-Control": "no-store" } });
}

/** Kein serverseitiger Stream (zustandslos). */
export function GET() {
  return new Response(null, { status: 405, headers: { Allow: "POST" } });
}

export function DELETE() {
  return new Response(null, { status: 405, headers: { Allow: "POST" } });
}
