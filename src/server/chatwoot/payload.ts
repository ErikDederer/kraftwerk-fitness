import { z } from "zod";

/**
 * Eingehende Chatwoot-Ereignisse (Agent-Bot-Webhook). Es werden nur die Felder gelesen,
 * die wir brauchen; alles andere wird ignoriert. Unbekannte Ereignisse → "ignore".
 */

const id = z.coerce.number().int().positive();

const sender = z
  .object({
    id: id.optional(),
    name: z.string().max(300).optional().nullable(),
    type: z.string().max(40).optional().nullable(),
    phone_number: z.string().max(40).optional().nullable(),
  })
  .loose();

const conversationRef = z
  .object({
    id,
    status: z.string().max(20).optional(),
    channel: z.string().max(60).optional().nullable(),
    contact_inbox: z.object({ contact_id: id.optional() }).loose().optional().nullable(),
    meta: z.object({ sender: sender.optional().nullable() }).loose().optional().nullable(),
  })
  .loose();

const messageEvent = z
  .object({
    event: z.enum(["message_created", "message_updated"]),
    id,
    content: z.string().max(20_000).optional().nullable(),
    message_type: z.union([z.string(), z.number()]),
    private: z.boolean().optional().nullable(),
    content_type: z.string().max(40).optional().nullable(),
    sender: sender.optional().nullable(),
    account: z.object({ id }).loose().optional().nullable(),
    conversation: conversationRef,
    attachments: z.array(z.unknown()).optional().nullable(),
    additional_attributes: z.object({ template_params: z.unknown().optional() }).loose().optional().nullable(),
  })
  .loose();

const conversationEvent = z
  .object({
    event: z.enum(["conversation_status_changed", "conversation_resolved", "conversation_opened", "conversation_updated"]),
    id,
    status: z.string().max(20).optional(),
    channel: z.string().max(60).optional().nullable(),
    account_id: id.optional(),
    account: z.object({ id }).loose().optional().nullable(),
  })
  .loose();

export type Channel = "whatsapp" | "instagram" | "facebook" | "web" | "email" | "other";

/** Chatwoot-Kanaltyp (z. B. "Channel::Whatsapp") → unser Kanal */
export function mapChannel(channelType: string | null | undefined): Channel {
  switch (channelType) {
    case "Channel::Whatsapp":
      return "whatsapp";
    case "Channel::Instagram":
      return "instagram";
    case "Channel::FacebookPage":
      return "facebook";
    case "Channel::WebWidget":
      return "web";
    case "Channel::Email":
      return "email";
    default:
      return "other";
  }
}

/**
 * Click-to-WhatsApp: Meta hängt an die erste Nachricht ein „referral“ (source_type „ad“, ctwa_clid) an.
 * Wo Chatwoot es durchreicht, ist nicht dokumentiert – geprüft werden die bekannten Stellen (Nachricht und
 * Gespräch, jeweils content_/additional_attributes). Fehlt die Angabe, bleibt die Herkunft „WhatsApp“.
 */
export function hasAdReferral(payload: unknown): boolean {
  const p = payload as Record<string, unknown> | null;
  const conversation = (p?.conversation ?? null) as Record<string, unknown> | null;
  const places = [p?.content_attributes, p?.additional_attributes, conversation?.additional_attributes, conversation?.custom_attributes];
  return places.some((place) => {
    const referral = (place as { referral?: { source_type?: unknown; ctwa_clid?: unknown } } | null | undefined)?.referral;
    return Boolean(referral && (referral.source_type === "ad" || typeof referral.ctwa_clid === "string"));
  });
}

export type ChatwootEvent =
  | {
      kind: "customer_message";
      accountId?: number;
      messageId: number;
      conversationId: number;
      contactId: number;
      contactName: string;
      phone: string | null;
      channel: Channel;
      text: string;
      hasAttachments: boolean;
      /** Nachricht kam über eine Click-to-WhatsApp-Anzeige (Meta liefert dazu „referral“) */
      fromAd: boolean;
    }
  | {
      kind: "staff_message";
      accountId?: number;
      messageId: number;
      conversationId: number;
      authorName: string;
      text: string;
    }
  | { kind: "status_changed"; accountId?: number; conversationId: number; status: "open" | "pending" | "resolved" | "snoozed" }
  | { kind: "ignore"; reason: string };

function isType(value: string | number, name: string, numeric: number) {
  return value === name || value === numeric;
}

/** Ordnet ein Ereignis ein – ohne Seiteneffekte (unit-testbar). */
export function classifyChatwootEvent(json: unknown): ChatwootEvent {
  const event = typeof json === "object" && json !== null ? (json as { event?: unknown }).event : undefined;

  if (event === "message_created") {
    const p = messageEvent.safeParse(json);
    if (!p.success) return { kind: "ignore", reason: "invalid_message_payload" };
    const m = p.data;
    if (m.private) return { kind: "ignore", reason: "private_note" };
    const text = (m.content ?? "").trim();
    const hasAttachments = (m.attachments?.length ?? 0) > 0;
    const accountId = m.account?.id;

    if (isType(m.message_type, "incoming", 0)) {
      const s = m.sender ?? m.conversation.meta?.sender ?? undefined;
      const contactId = s?.id ?? m.conversation.contact_inbox?.contact_id;
      if (!contactId) return { kind: "ignore", reason: "missing_contact" };
      if (!text && !hasAttachments) return { kind: "ignore", reason: "empty_message" };
      return {
        kind: "customer_message",
        accountId,
        messageId: m.id,
        conversationId: m.conversation.id,
        contactId,
        contactName: (s?.name ?? "").trim(),
        phone: s?.phone_number?.trim() || null,
        channel: mapChannel(m.conversation.channel),
        text,
        hasAttachments,
        fromAd: hasAdReferral(json),
      };
    }

    if (isType(m.message_type, "outgoing", 1)) {
      // Echo unseres eigenen Bots oder automatische Nachrichten → ignorieren
      if (m.sender?.type !== "user") return { kind: "ignore", reason: "not_human_outgoing" };
      // Vorlagen aus „Kunden zurückholen“ hält die App selbst fest – kein Wechsel zum Team
      if (m.additional_attributes?.template_params) return { kind: "ignore", reason: "campaign_template" };
      if (!text && !hasAttachments) return { kind: "ignore", reason: "empty_message" };
      return {
        kind: "staff_message",
        accountId,
        messageId: m.id,
        conversationId: m.conversation.id,
        authorName: (m.sender?.name ?? "").trim(),
        text,
      };
    }
    return { kind: "ignore", reason: "other_message_type" };
  }

  if (event === "conversation_status_changed" || event === "conversation_resolved" || event === "conversation_opened") {
    const p = conversationEvent.safeParse(json);
    if (!p.success) return { kind: "ignore", reason: "invalid_conversation_payload" };
    const status =
      event === "conversation_resolved" ? "resolved" : event === "conversation_opened" ? "open" : p.data.status;
    if (status !== "open" && status !== "pending" && status !== "resolved" && status !== "snoozed") {
      return { kind: "ignore", reason: "unknown_status" };
    }
    return { kind: "status_changed", accountId: p.data.account?.id ?? p.data.account_id, conversationId: p.data.id, status };
  }

  return { kind: "ignore", reason: `event:${String(event ?? "unknown").slice(0, 40)}` };
}
