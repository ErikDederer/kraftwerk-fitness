import { log } from "@/server/log";
import { after, type NextRequest } from "next/server";
import { defaultClientFactory } from "@/server/chatwoot/links";
import { MAX_WEBHOOK_BYTES, processChatwootWebhook } from "@/server/chatwoot/webhook";
import { getConfigResult } from "@/server/config";
import { createServiceClient } from "@/server/supabase/clients";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Eingang für Chatwoot (Agent-Bot-Webhook). Das Token in der URL ordnet den Betrieb zu;
 * die Antwort erfolgt sofort, Engine und Zustellung laufen danach (after).
 * Bewusst keine Protokollierung von Nachrichteninhalten.
 */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/channels/chatwoot/[token]">) {
  const result = getConfigResult();
  if (!result.ok) return Response.json({ error: "Nicht konfiguriert" }, { status: 503 });
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > MAX_WEBHOOK_BYTES) return Response.json({ error: "Zu groß" }, { status: 413 });

  const { token } = await ctx.params;
  const config = result.config;
  const response = await processChatwootWebhook(
    {
      db: createServiceClient(),
      config,
      clientFactory: defaultClientFactory(config),
      schedule: (task) =>
        after(async () => {
          try {
            await task();
          } catch (e) {
            log.error("chatwoot.processing_failed", { error: e instanceof Error ? e : new Error("unbekannt") });
          }
        }),
    },
    {
      token,
      rawBody: await request.text(),
      signature: request.headers.get("x-chatwoot-signature"),
      timestamp: request.headers.get("x-chatwoot-timestamp"),
    },
  );
  return Response.json(response.body, { status: response.status, headers: { "Cache-Control": "no-store" } });
}
