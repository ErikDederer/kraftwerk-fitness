import "server-only";
import type { AppConfig } from "@/server/config";
import { decryptSecret, parseEncryptionKey, sha256Hex } from "@/server/crypto/secretbox";
import type { Db } from "@/server/supabase/clients";
import { createChatwootHttpClient, createChatwootMockClient, type ChatwootClient } from "./client";

export type ChatwootLink = {
  businessId: string;
  accountId: number;
  handoffTeamId: number | null;
  handoffLabel: string;
  status: "active" | "disabled";
  botTokenCiphertext: string | null;
  webhookSecretCiphertext: string | null;
};

const COLUMNS =
  "business_id, account_id, handoff_team_id, handoff_label, status, bot_token_ciphertext, webhook_secret_ciphertext";

type Row = {
  business_id: string;
  account_id: number;
  handoff_team_id: number | null;
  handoff_label: string;
  status: string;
  bot_token_ciphertext: string | null;
  webhook_secret_ciphertext: string | null;
};

function toLink(r: Row): ChatwootLink {
  return {
    businessId: r.business_id,
    accountId: Number(r.account_id),
    handoffTeamId: r.handoff_team_id === null ? null : Number(r.handoff_team_id),
    handoffLabel: r.handoff_label,
    status: r.status === "disabled" ? "disabled" : "active",
    botTokenCiphertext: r.bot_token_ciphertext,
    webhookSecretCiphertext: r.webhook_secret_ciphertext,
  };
}

/** Webhook-Token (aus der URL) → Betriebsverknüpfung. Nur der Hash wird verglichen. */
export async function findLinkByWebhookToken(db: Db, token: string): Promise<ChatwootLink | null> {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) return null;
  const { data } = await db.from("chatwoot_links").select(COLUMNS).eq("webhook_token_hash", sha256Hex(token)).maybeSingle();
  return data ? toLink(data as Row) : null;
}

export async function findLinkByBusiness(db: Db, businessId: string): Promise<ChatwootLink | null> {
  const { data } = await db.from("chatwoot_links").select(COLUMNS).eq("business_id", businessId).maybeSingle();
  return data ? toLink(data as Row) : null;
}

export function decryptLinkSecret(config: AppConfig, box: string | null): string | null {
  const key = parseEncryptionKey(config.encryptionKey);
  if (!box || !key) return null;
  try {
    return decryptSecret(box, key);
  } catch {
    return null;
  }
}

export type ClientFactory = (link: ChatwootLink) => ChatwootClient | null;

/**
 * Echter API-Client nur im Connected-Modus mit Basis-URL, Schlüssel und Bot-Token.
 * Im Demo-Modus immer der Mock (es werden keine echten Nachrichten versendet).
 */
export function defaultClientFactory(config: AppConfig): ClientFactory {
  return (link) => {
    if (config.isDemo) return createChatwootMockClient();
    const token = decryptLinkSecret(config, link.botTokenCiphertext);
    if (!config.chatwoot.baseUrl || !token) return null;
    return createChatwootHttpClient({ baseUrl: config.chatwoot.baseUrl, accountId: link.accountId, token });
  };
}
