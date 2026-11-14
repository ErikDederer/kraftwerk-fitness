import { timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { getConfigResult } from "@/server/config";
import { MAX_META_WEBHOOK_BYTES, processLeadgenWebhook, verifyMetaSignature } from "@/server/meta/leads";
import { rateLimit } from "@/server/rate-limit";
import { createServiceClient } from "@/server/supabase/clients";

export const dynamic = "force-dynamic";

const text = (body: string, status: number) => new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });

/** Einrichtung des Webhooks in der Meta-App: Meta ruft mit hub.verify_token auf und erwartet hub.challenge zurück. */
export function GET(request: NextRequest) {
  const result = getConfigResult();
  const expected = result.ok ? result.config.meta?.webhookVerifyToken : undefined;
  const p = request.nextUrl.searchParams;
  const given = p.get("hub.verify_token") ?? "";
  if (!expected || p.get("hub.mode") !== "subscribe") return text("Nicht eingerichtet", 404);
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return text("Nicht autorisiert", 403);
  return text((p.get("hub.challenge") ?? "").slice(0, 200), 200);
}

/** Lead-Anzeigen: nur mit gültiger Signatur des App-Geheimnisses; Antwort immer schnell und ohne Details. */
export async function POST(request: NextRequest) {
  const result = getConfigResult();
  const secret = result.ok ? result.config.meta?.appSecret : undefined;
  if (!result.ok || !secret) return text("Nicht eingerichtet", 404);
  if (!(await rateLimit("meta-webhook", 600, 60_000)).ok) return text("Zu viele Anfragen", 429);
  const raw = await request.text();
  if (raw.length > MAX_META_WEBHOOK_BYTES) return text("Zu groß", 413);
  if (!verifyMetaSignature(raw, request.headers.get("x-hub-signature-256"), secret)) return text("Nicht autorisiert", 401);
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return text("Ungültig", 400);
  }
  await processLeadgenWebhook(createServiceClient(), result.config, body);
  return text("ok", 200);
}
