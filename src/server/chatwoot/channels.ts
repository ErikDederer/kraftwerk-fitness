import "server-only";
import { randomBytes } from "node:crypto";
import { channelOfInboxType, isChannelKey, type ChannelKey } from "@/domain/channels";
import type { AppConfig } from "@/server/config";
import type { Db } from "@/server/supabase/clients";
import { decryptLinkSecret } from "./links";

/**
 * Kanäle für Nicht-Techniker: Status je Kanal, Bot-Zuweisung und Website-Chat – ohne dass die Inhaberin
 * IDs oder Tokens sieht. Grundlage ist der Zugriffstoken des Einrichtungs-Nutzers (api_token_ciphertext),
 * den die automatische Einrichtung anlegt. Im Demo-Modus wird nur simuliert (keine echte Inbox).
 */

type Deps = { fetch?: typeof fetch; now?: Date };

export type ChannelState = {
  linked: boolean;
  accountId: number | null;
  connected: ChannelKey[];
  webWidgetToken: string | null;
  canAutomate: boolean;
};

const SYNC_INTERVAL_MS = 60_000;

async function loadLink(db: Db, studioId: string) {
  const { data } = await db
    .from("chatwoot_links")
    .select("account_id, agent_bot_id, api_token_ciphertext, connected_channels, web_inbox_id, web_widget_token, channels_synced_at")
    .eq("studio_id", studioId)
    .maybeSingle();
  return data;
}

function api(config: AppConfig, token: string, deps: Deps) {
  const f = deps.fetch ?? fetch;
  return async <T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> => {
    const res = await f(`${config.chatwoot.baseUrl}${path}`, {
      method,
      headers: { "Content-Type": "application/json", api_access_token: token },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(8_000),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`Chatwoot ${method} ${path.replace(/\d+/g, ":id")} → ${res.status}`);
    return (await res.json()) as T;
  };
}

/** Merkt einen Kanal als verbunden (z. B. bei der ersten Nachricht über diesen Kanal). */
export async function markChannelConnected(db: Db, studioId: string, channel: string) {
  if (!isChannelKey(channel)) return;
  const key = channel;
  const { data } = await db.from("chatwoot_links").select("connected_channels").eq("studio_id", studioId).maybeSingle();
  if (!data || data.connected_channels.includes(key)) return;
  await db.from("chatwoot_links").update({ connected_channels: [...data.connected_channels, key] }).eq("studio_id", studioId);
}

/**
 * Gleicht die Kanäle mit der Team-Inbox ab (höchstens einmal pro Minute) und weist neuen Inboxen
 * die Assistenz zu – der frühere Handgriff „unter Bot die Tresen Assistenz auswählen“ entfällt.
 * Fehler beim Abgleich ändern nichts am gespeicherten Stand.
 */
export async function getChannelState(db: Db, config: AppConfig, studioId: string, deps: Deps = {}): Promise<ChannelState> {
  const link = await loadLink(db, studioId);
  if (!link) return { linked: false, accountId: null, connected: [], webWidgetToken: null, canAutomate: false };
  const token = config.isDemo ? null : decryptLinkSecret(config, link.api_token_ciphertext);
  const state: ChannelState = {
    linked: true,
    accountId: Number(link.account_id),
    connected: link.connected_channels as ChannelKey[],
    webWidgetToken: link.web_widget_token,
    canAutomate: config.isDemo || Boolean(token && config.chatwoot.baseUrl),
  };
  const now = deps.now ?? new Date();
  const fresh = link.channels_synced_at && now.getTime() - new Date(link.channels_synced_at).getTime() < SYNC_INTERVAL_MS;
  if (!token || !config.chatwoot.baseUrl || fresh) return state;

  try {
    const call = api(config, token, deps);
    const { payload } = await call<{ payload: { id: number; channel_type: string; website_token?: string }[] }>("GET", `/api/v1/accounts/${link.account_id}/inboxes`);
    const connected = new Set<ChannelKey>();
    let web: { id: number; token: string } | null = null;
    for (const inbox of payload ?? []) {
      const key = channelOfInboxType(inbox.channel_type);
      if (!key) continue;
      connected.add(key);
      if (key === "web" && inbox.website_token && !web) web = { id: inbox.id, token: inbox.website_token };
      if (link.agent_bot_id) {
        await call("POST", `/api/v1/accounts/${link.account_id}/inboxes/${inbox.id}/set_agent_bot`, { agent_bot: link.agent_bot_id }).catch(() => undefined);
      }
    }
    const update = {
      connected_channels: [...connected],
      channels_synced_at: now.toISOString(),
      ...(web && !link.web_widget_token ? { web_inbox_id: web.id, web_widget_token: web.token } : {}),
    };
    await db.from("chatwoot_links").update(update).eq("studio_id", studioId);
    return { ...state, connected: [...connected], webWidgetToken: link.web_widget_token ?? web?.token ?? null };
  } catch {
    return state;
  }
}

/** Website-Chat mit einem Klick: Inbox anlegen, Assistenz zuweisen, Code bereitstellen. */
export async function connectWebChat(
  db: Db,
  config: AppConfig,
  studio: { id: string; name: string },
  deps: Deps = {},
): Promise<{ ok: true; token: string } | { ok: false; error: string }> {
  const link = await loadLink(db, studio.id);
  if (!link) return { ok: false, error: "Deine Team-Inbox ist noch nicht eingerichtet." };
  if (link.web_widget_token) return { ok: true, token: link.web_widget_token };

  if (config.isDemo) {
    const token = `demo${randomBytes(12).toString("hex")}`;
    await db
      .from("chatwoot_links")
      .update({ web_widget_token: token, connected_channels: [...new Set([...link.connected_channels, "web"])] })
      .eq("studio_id", studio.id);
    return { ok: true, token };
  }
  const token = decryptLinkSecret(config, link.api_token_ciphertext);
  if (!token || !config.chatwoot.baseUrl) return { ok: false, error: "Die automatische Einrichtung ist für dein Studio noch nicht aktiv. Wir kümmern uns darum." };
  try {
    const call = api(config, token, deps);
    const inbox = await call<{ id: number; website_token: string }>("POST", `/api/v1/accounts/${link.account_id}/inboxes`, {
      name: "Website-Chat",
      channel: { type: "web_widget", website_url: config.baseUrl, welcome_title: `Hallo! Hier ist ${studio.name}.`, widget_color: "#047857" },
    });
    if (link.agent_bot_id) {
      await call("POST", `/api/v1/accounts/${link.account_id}/inboxes/${inbox.id}/set_agent_bot`, { agent_bot: link.agent_bot_id });
    }
    await db
      .from("chatwoot_links")
      .update({ web_inbox_id: inbox.id, web_widget_token: inbox.website_token, connected_channels: [...new Set([...link.connected_channels, "web"])] })
      .eq("studio_id", studio.id);
    return { ok: true, token: inbox.website_token };
  } catch {
    return { ok: false, error: "Die Team-Inbox ist gerade nicht erreichbar. Bitte versuch es gleich noch einmal." };
  }
}

/** Demo: Verbindung eines Kanals simulieren (es entsteht keine echte Inbox). */
export async function simulateChannel(db: Db, studioId: string, channel: ChannelKey) {
  const link = await loadLink(db, studioId);
  if (!link) return false;
  await db
    .from("chatwoot_links")
    .update({ connected_channels: [...new Set([...link.connected_channels, channel])] })
    .eq("studio_id", studioId);
  return true;
}
