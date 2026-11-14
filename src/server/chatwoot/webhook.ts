import "server-only";
import { markChannelConnected } from "./channels";
import { handleCustomerMessage, type EngineDeps } from "@/server/assistant/engine";
import type { AppConfig } from "@/server/config";
import type { Db } from "@/server/supabase/clients";
import { deliverOutbox } from "./outbox";
import { decryptLinkSecret, findLinkByWebhookToken, type ClientFactory } from "./links";
import { classifyChatwootEvent, type ChatwootEvent } from "./payload";
import { verifyChatwootSignature } from "./signature";

export const MAX_WEBHOOK_BYTES = 512_000;

export type WebhookDeps = {
  db: Db;
  config: AppConfig;
  clientFactory: ClientFactory;
  /** Führt Arbeit nach der Antwort aus (Route: next/server `after`, Tests: sofort) */
  schedule: (task: () => Promise<void>) => void;
  adapter?: EngineDeps["adapter"];
  now?: () => Date;
};

export type WebhookResponse = { status: number; body: Record<string, unknown> };

const ATTACHMENT_ONLY_TEXT = "[Anhang ohne Text]";

/**
 * Verarbeitet einen Agent-Bot-Webhook von Chatwoot.
 * Reihenfolge: Token → Betrieb · Signatur (falls Secret hinterlegt) · Account-Abgleich ·
 * Einordnung · schnelle Antwort · Engine + Zustellung im Hintergrund.
 * Antwortet bei unbekanntem Token bewusst mit 404 (kein Hinweis auf gültige Tokens).
 */
export async function processChatwootWebhook(
  deps: WebhookDeps,
  input: { token: string; rawBody: string; signature: string | null; timestamp: string | null },
): Promise<WebhookResponse> {
  const { db, config } = deps;
  if (input.rawBody.length > MAX_WEBHOOK_BYTES) return { status: 413, body: { error: "Zu groß" } };

  const link = await findLinkByWebhookToken(db, input.token);
  if (!link) return { status: 404, body: { error: "Unbekannt" } };
  if (link.status !== "active") return { status: 200, body: { ignored: "disabled" } };

  if (link.webhookSecretCiphertext) {
    const secret = decryptLinkSecret(config, link.webhookSecretCiphertext);
    const ok =
      secret !== null &&
      verifyChatwootSignature({ rawBody: input.rawBody, signature: input.signature, timestamp: input.timestamp, secret });
    if (!ok) return { status: 401, body: { error: "Ungültige Signatur" } };
  }

  let json: unknown;
  try {
    json = JSON.parse(input.rawBody);
  } catch {
    return { status: 400, body: { error: "Kein JSON" } };
  }

  const event = classifyChatwootEvent(json);
  if (event.kind !== "ignore" && event.accountId !== undefined && event.accountId !== link.accountId) {
    return { status: 403, body: { error: "Account passt nicht zum Betrieb" } };
  }

  await db.from("chatwoot_links").update({ last_event_at: new Date().toISOString() }).eq("business_id", link.businessId);

  const deliver = async () => {
    await deliverOutbox(db, link, deps.clientFactory(link));
  };

  switch (event.kind) {
    case "ignore":
      return { status: 200, body: { ignored: event.reason } };

    case "customer_message": {
      const { data, error } = await db.rpc("channel_upsert_chatwoot_conversation", {
        p_business_id: link.businessId,
        p_chatwoot_contact_id: event.contactId,
        p_display_name: event.contactName,
        p_phone: event.phone ?? "",
        p_chatwoot_conversation_id: event.conversationId,
        p_channel: event.channel,
      });
      const row = data?.[0];
      if (error || !row) return { status: 500, body: { error: "Zuordnung fehlgeschlagen" } };
      await markChannelConnected(db, link.businessId, event.channel);
      // Herkunft „Anzeige“ nur für Kontakte, die bisher schlicht als WhatsApp-Kontakt geführt sind
      if (event.fromAd && event.channel === "whatsapp") {
        await db.from("contacts").update({ source: "whatsapp_ad" }).eq("business_id", link.businessId).eq("chatwoot_contact_id", event.contactId).eq("source", "whatsapp");
      }
      deps.schedule(async () => {
        await handleCustomerMessage(
          { db, config, adapter: deps.adapter, now: deps.now },
          {
            businessId: link.businessId,
            conversationId: row.conversation_id,
            text: event.text || ATTACHMENT_ONLY_TEXT,
            provider: "chatwoot",
            externalId: `in:${event.messageId}`,
          },
        );
        await deliver();
      });
      return { status: 200, body: { accepted: "customer_message" } };
    }

    case "staff_message": {
      const conv = await findConversation(db, link.businessId, event.conversationId);
      if (!conv) return { status: 200, body: { ignored: "unknown_conversation" } };
      await db.rpc("channel_record_staff_message", {
        p_business_id: link.businessId,
        p_conversation_id: conv,
        p_body: event.text,
        p_external_id: String(event.messageId),
        p_author_name: event.authorName,
      });
      return { status: 200, body: { accepted: "staff_message" } };
    }

    case "status_changed": {
      const conv = await findConversation(db, link.businessId, event.conversationId);
      if (!conv) return { status: 200, body: { ignored: "unknown_conversation" } };
      if (event.status === "snoozed") return { status: 200, body: { ignored: "snoozed" } };
      await db.rpc("channel_apply_chatwoot_status", {
        p_business_id: link.businessId,
        p_conversation_id: conv,
        p_chatwoot_status: event.status,
      });
      deps.schedule(deliver);
      return { status: 200, body: { accepted: "status_changed" } };
    }
  }
}

async function findConversation(db: Db, businessId: string, chatwootConversationId: number): Promise<string | null> {
  const { data } = await db
    .from("conversations")
    .select("id")
    .eq("business_id", businessId)
    .eq("chatwoot_conversation_id", chatwootConversationId)
    .maybeSingle();
  return data?.id ?? null;
}

export type { ChatwootEvent };
