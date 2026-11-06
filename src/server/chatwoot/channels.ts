import "server-only";
import { randomBytes } from "node:crypto";
import { DEMO_ACCOUNTS, channelOfInboxType, isChannelKey, type ChannelKey } from "@/domain/channels";
import type { AppConfig } from "@/server/config";
import type { Db } from "@/server/supabase/clients";
import { decryptLinkSecret } from "./links";

/**
 * Kanäle für Nicht-Techniker: Status je Kanal, Bot-Zuweisung und Website-Chat – ohne dass die Inhaberin
 * IDs oder Tokens sieht. Grundlage ist der Zugriffstoken des Einrichtungs-Nutzers (api_token_ciphertext),
 * den die automatische Einrichtung anlegt. Im Demo-Modus wird nur simuliert (keine echte Inbox).
 */

type Deps = { fetch?: typeof fetch; now?: Date };

/** Verbundenes Konto je Kanal: Nummer, Profil, Seite oder Website – zur Anzeige, kein Geheimnis. */
export type ChannelAccount = { label: string; inboxId: number | null };
export type ChannelAccounts = Partial<Record<ChannelKey, ChannelAccount>>;

export type ChannelState = {
  linked: boolean;
  accountId: number | null;
  connected: ChannelKey[];
  accounts: ChannelAccounts;
  webWidgetToken: string | null;
  /** Erste Nachricht über den Website-Chat ist angekommen – der Code ist eingebaut. */
  webLive: boolean;
  canAutomate: boolean;
};

type ChatwootInbox = {
  id: number;
  name?: string;
  channel_type: string;
  website_token?: string;
  website_url?: string;
  phone_number?: string;
};

/** Anzeigename eines Kontos aus den Inbox-Daten (Nummer bei WhatsApp, Website beim Chat, sonst Name). */
export function accountLabel(inbox: ChatwootInbox): string {
  const label = (inbox.phone_number || (inbox.website_url ? inbox.website_url.replace(/^https?:\/\//, "").replace(/\/$/, "") : "") || inbox.name || "").trim();
  return label.slice(0, 80);
}

export function parseAccounts(value: unknown): ChannelAccounts {
  const out: ChannelAccounts = {};
  if (!value || typeof value !== "object") return out;
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (!isChannelKey(k) || !v || typeof v !== "object") continue;
    const { label, inbox_id } = v as { label?: unknown; inbox_id?: unknown };
    if (typeof label !== "string") continue;
    out[k] = { label, inboxId: typeof inbox_id === "number" ? inbox_id : null };
  }
  return out;
}

function serializeAccounts(a: ChannelAccounts) {
  return Object.fromEntries(Object.entries(a).map(([k, v]) => [k, { label: v.label, inbox_id: v.inboxId }]));
}

const SYNC_INTERVAL_MS = 60_000;

async function loadLink(db: Db, businessId: string) {
  const { data } = await db
    .from("chatwoot_links")
    .select("account_id, agent_bot_id, api_token_ciphertext, connected_channels, channel_accounts, web_inbox_id, web_widget_token, web_live_at, channels_synced_at")
    .eq("business_id", businessId)
    .maybeSingle();
  return data;
}

function api(config: AppConfig, token: string, deps: Deps) {
  const f = deps.fetch ?? fetch;
  return async <T>(method: "GET" | "POST" | "DELETE", path: string, body?: unknown): Promise<T> => {
    const res = await f(`${config.chatwoot.baseUrl}${path}`, {
      method,
      headers: { "Content-Type": "application/json", api_access_token: token },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(8_000),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`Chatwoot ${method} ${path.replace(/\d+/g, ":id")} → ${res.status}`);
    if (method === "DELETE") return undefined as T;
    return (await res.json()) as T;
  };
}

/** Merkt einen Kanal als verbunden (z. B. bei der ersten Nachricht über diesen Kanal). */
export async function markChannelConnected(db: Db, businessId: string, channel: string) {
  if (!isChannelKey(channel)) return;
  const key = channel;
  const { data } = await db.from("chatwoot_links").select("connected_channels, web_live_at").eq("business_id", businessId).maybeSingle();
  if (!data) return;
  const update: { connected_channels?: string[]; web_live_at?: string } = {};
  if (!data.connected_channels.includes(key)) update.connected_channels = [...data.connected_channels, key];
  // Erste Nachricht über den Website-Chat: Der Code ist eingebaut
  if (key === "web" && !data.web_live_at) update.web_live_at = new Date().toISOString();
  if (Object.keys(update).length) await db.from("chatwoot_links").update(update).eq("business_id", businessId);
}

/**
 * Gleicht die Kanäle mit der Team-Inbox ab (höchstens einmal pro Minute) und weist neuen Inboxen
 * die Assistenz zu – der frühere Handgriff „unter Bot die Tresen Assistenz auswählen“ entfällt.
 * Fehler beim Abgleich ändern nichts am gespeicherten Stand.
 */
export async function getChannelState(db: Db, config: AppConfig, businessId: string, deps: Deps = {}): Promise<ChannelState> {
  const link = await loadLink(db, businessId);
  if (!link) return { linked: false, accountId: null, connected: [], accounts: {}, webWidgetToken: null, webLive: false, canAutomate: false };
  const token = config.isDemo ? null : decryptLinkSecret(config, link.api_token_ciphertext);
  const state: ChannelState = {
    linked: true,
    accountId: Number(link.account_id),
    connected: link.connected_channels as ChannelKey[],
    accounts: parseAccounts(link.channel_accounts),
    webWidgetToken: link.web_widget_token,
    webLive: Boolean(link.web_live_at),
    canAutomate: config.isDemo || Boolean(token && config.chatwoot.baseUrl),
  };
  const now = deps.now ?? new Date();
  const fresh = link.channels_synced_at && now.getTime() - new Date(link.channels_synced_at).getTime() < SYNC_INTERVAL_MS;
  if (!token || !config.chatwoot.baseUrl || fresh) return state;

  try {
    const call = api(config, token, deps);
    const { payload } = await call<{ payload: ChatwootInbox[] }>("GET", `/api/v1/accounts/${link.account_id}/inboxes`);
    const connected = new Set<ChannelKey>();
    const accounts: ChannelAccounts = {};
    let web: { id: number; token: string } | null = null;
    for (const inbox of payload ?? []) {
      const key = channelOfInboxType(inbox.channel_type);
      if (!key) continue;
      connected.add(key);
      if (!accounts[key]) accounts[key] = { label: accountLabel(inbox), inboxId: inbox.id };
      if (key === "web" && inbox.website_token && !web) web = { id: inbox.id, token: inbox.website_token };
      if (link.agent_bot_id) {
        await call("POST", `/api/v1/accounts/${link.account_id}/inboxes/${inbox.id}/set_agent_bot`, { agent_bot: link.agent_bot_id }).catch(() => undefined);
      }
    }
    const update = {
      connected_channels: [...connected],
      channel_accounts: serializeAccounts(accounts),
      channels_synced_at: now.toISOString(),
      ...(web && !link.web_widget_token ? { web_inbox_id: web.id, web_widget_token: web.token } : {}),
    };
    await db.from("chatwoot_links").update(update).eq("business_id", businessId);
    return { ...state, connected: [...connected], accounts, webWidgetToken: link.web_widget_token ?? web?.token ?? null };
  } catch {
    return state;
  }
}

/** Website-Chat mit einem Klick: Inbox anlegen, Assistenz zuweisen, Code bereitstellen. */
export async function connectWebChat(
  db: Db,
  config: AppConfig,
  business: { id: string; name: string },
  deps: Deps = {},
): Promise<{ ok: true; token: string } | { ok: false; error: string }> {
  const link = await loadLink(db, business.id);
  if (!link) return { ok: false, error: "Deine Team-Inbox ist noch nicht eingerichtet." };
  if (link.web_widget_token) return { ok: true, token: link.web_widget_token };

  if (config.isDemo) {
    const token = `demo${randomBytes(12).toString("hex")}`;
    await db
      .from("chatwoot_links")
      .update({
        web_widget_token: token,
        connected_channels: [...new Set([...link.connected_channels, "web"])],
        channel_accounts: serializeAccounts({ ...parseAccounts(link.channel_accounts), web: { label: "Deine Website", inboxId: null } }),
      })
      .eq("business_id", business.id);
    return { ok: true, token };
  }
  const token = decryptLinkSecret(config, link.api_token_ciphertext);
  if (!token || !config.chatwoot.baseUrl) return { ok: false, error: "Die automatische Einrichtung ist für deinen Betrieb noch nicht aktiv. Wir kümmern uns darum." };
  try {
    const call = api(config, token, deps);
    const inbox = await call<{ id: number; website_token: string }>("POST", `/api/v1/accounts/${link.account_id}/inboxes`, {
      name: "Website-Chat",
      channel: { type: "web_widget", website_url: config.baseUrl, welcome_title: `Hallo! Hier ist ${business.name}.`, widget_color: "#047857" },
    });
    if (link.agent_bot_id) {
      await call("POST", `/api/v1/accounts/${link.account_id}/inboxes/${inbox.id}/set_agent_bot`, { agent_bot: link.agent_bot_id });
    }
    await db
      .from("chatwoot_links")
      .update({
        web_inbox_id: inbox.id,
        web_widget_token: inbox.website_token,
        connected_channels: [...new Set([...link.connected_channels, "web"])],
        channel_accounts: serializeAccounts({ ...parseAccounts(link.channel_accounts), web: { label: accountLabel({ ...inbox, channel_type: "Channel::WebWidget", website_url: config.baseUrl }), inboxId: inbox.id } }),
      })
      .eq("business_id", business.id);
    return { ok: true, token: inbox.website_token };
  } catch {
    return { ok: false, error: "Die Team-Inbox ist gerade nicht erreichbar. Bitte versuch es gleich noch einmal." };
  }
}

/** Demo: Verbindung eines Kanals simulieren (es entsteht keine echte Inbox). */
export async function simulateChannel(db: Db, businessId: string, channel: ChannelKey) {
  const link = await loadLink(db, businessId);
  if (!link) return false;
  await db
    .from("chatwoot_links")
    .update({
      connected_channels: [...new Set([...link.connected_channels, channel])],
      channel_accounts: serializeAccounts({ ...parseAccounts(link.channel_accounts), [channel]: { label: DEMO_ACCOUNTS[channel], inboxId: null } }),
    })
    .eq("business_id", businessId);
  return true;
}

/**
 * Kanal trennen: Die Inbox wird in der Team-Inbox gelöscht (Demo: nur der Status).
 * Der Gesprächsverlauf in der App bleibt erhalten; neue Nachrichten über den Kanal kommen nicht mehr an.
 */
export async function disconnectChannel(
  db: Db,
  config: AppConfig,
  businessId: string,
  channel: ChannelKey,
  deps: Deps = {},
): Promise<{ ok: true } | { ok: false; error: string }> {
  const link = await loadLink(db, businessId);
  if (!link || !link.connected_channels.includes(channel)) return { ok: false, error: "Dieser Kanal ist nicht verbunden." };
  const accounts = parseAccounts(link.channel_accounts);
  if (!config.isDemo) {
    const token = decryptLinkSecret(config, link.api_token_ciphertext);
    const inboxId = accounts[channel]?.inboxId ?? (channel === "web" ? link.web_inbox_id : null);
    if (!token || !config.chatwoot.baseUrl || !inboxId) {
      return { ok: false, error: "Trennen ist gerade nicht möglich. Bitte melde dich beim Support." };
    }
    try {
      await api(config, token, deps)("DELETE", `/api/v1/accounts/${link.account_id}/inboxes/${inboxId}`);
    } catch {
      return { ok: false, error: "Die Team-Inbox ist gerade nicht erreichbar. Bitte versuch es gleich noch einmal." };
    }
  }
  delete accounts[channel];
  await db
    .from("chatwoot_links")
    .update({
      connected_channels: link.connected_channels.filter((c) => c !== channel),
      channel_accounts: serializeAccounts(accounts),
      ...(channel === "web" ? { web_inbox_id: null, web_widget_token: null, web_live_at: null } : {}),
    })
    .eq("business_id", businessId);
  return { ok: true };
}
