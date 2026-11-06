import "server-only";
import type { AppConfig } from "@/server/config";
import { decryptLinkSecret, findLinkByBusiness } from "@/server/chatwoot/links";
import type { Db } from "@/server/supabase/clients";

export type TemplateMessage = {
  businessId: string;
  contactId: string;
  displayName: string;
  phone: string;
  chatwootContactId: number | null;
  template: { name: string; language: string; category: string; body: string };
  params: string[];
  rendered: string;
};

export interface CampaignSender {
  readonly kind: "demo" | "chatwoot";
  send(msg: TemplateMessage): Promise<{ externalId: string }>;
}

/**
 * Demo: Es wird NICHTS versendet. Die Nachricht erscheint nur im Gesprächsverlauf der App
 * (Systemhinweis + Text), damit der Ablauf vorgeführt werden kann.
 */
export function createDemoSender(db: Db): CampaignSender {
  return {
    kind: "demo",
    async send(msg) {
      const conversationId = await recordCampaignMessage(db, msg, null, true);
      return { externalId: `demo:${conversationId}` };
    },
  };
}

/** Hält die Kampagnen-Nachricht im Gesprächsverlauf fest: Absender „Kampagne“, Status „Wartet auf Antwort“. */
async function recordCampaignMessage(db: Db, msg: TemplateMessage, chatwootConversationId: number | null, simulated: boolean) {
  const { data, error } = await db.rpc("campaign_record_message", {
    p_business_id: msg.businessId,
    p_contact_id: msg.contactId,
    p_body: msg.rendered,
    p_template: msg.template.name,
    p_simulated: simulated,
    ...(chatwootConversationId ? { p_chatwoot_conversation_id: chatwootConversationId } : {}),
  });
  if (error || !data) throw new Error("Kampagnen-Nachricht konnte nicht gespeichert werden");
  return data;
}

/**
 * Chatwoot (Connected): legt bei Bedarf den Kontakt in der WhatsApp-Inbox an und startet ein Gespräch
 * mit der freigegebenen Vorlage. Benötigt Inbox-ID und Nutzer-API-Token (HANDOFF.md).
 * Hinweis: Gegen eine echte WhatsApp-Nummer erst nach Meta-Freigabe getestet werden (HANDOFF.md H4).
 */
export function createChatwootSender(opts: {
  /** Service-Client: die gesendete Vorlage erscheint auch im Gesprächsverlauf der App */
  db?: Db;
  baseUrl: string;
  accountId: number;
  inboxId: number;
  token: string;
  fetch?: typeof fetch;
}): CampaignSender {
  const f = opts.fetch ?? fetch;
  const base = `${opts.baseUrl.replace(/\/$/, "")}/api/v1/accounts/${opts.accountId}`;
  async function call<T>(path: string, body: unknown): Promise<T> {
    const res = await f(`${base}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", api_access_token: opts.token },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`Chatwoot POST ${path.replace(/\d+/g, ":id")} → ${res.status}`);
    return (await res.json()) as T;
  }
  return {
    kind: "chatwoot",
    async send(msg) {
      let contactId = msg.chatwootContactId;
      if (!contactId) {
        const created = await call<{ payload?: { contact?: { id: number } } }>("/contacts", {
          inbox_id: opts.inboxId,
          name: msg.displayName,
          phone_number: msg.phone,
        });
        contactId = created.payload?.contact?.id ?? null;
        if (!contactId) throw new Error("Kontakt konnte nicht angelegt werden");
      }
      const conv = await call<{ id: number }>("/conversations", {
        inbox_id: opts.inboxId,
        contact_id: contactId,
        status: "pending",
        message: {
          content: msg.rendered,
          template_params: {
            name: msg.template.name,
            category: msg.template.category.toUpperCase(),
            language: msg.template.language,
            processed_params: Object.fromEntries(msg.params.map((p, i) => [String(i + 1), p])),
          },
        },
      });
      if (opts.db) await recordCampaignMessage(opts.db, { ...msg, chatwootContactId: contactId }, conv.id, false);
      return { externalId: `cw:${conv.id}` };
    },
  };
}

export async function getCampaignSender(db: Db, config: AppConfig, businessId: string): Promise<CampaignSender | null> {
  if (config.isDemo) return createDemoSender(db);
  const link = await findLinkByBusiness(db, businessId);
  if (!link || link.status !== "active" || !config.chatwoot.baseUrl) return null;
  const { data } = await db.from("chatwoot_links").select("whatsapp_inbox_id, api_token_ciphertext").eq("business_id", businessId).single();
  const token = decryptLinkSecret(config, data?.api_token_ciphertext ?? null);
  if (!data?.whatsapp_inbox_id || !token) return null;
  return createChatwootSender({ db, baseUrl: config.chatwoot.baseUrl, accountId: link.accountId, inboxId: Number(data.whatsapp_inbox_id), token });
}
