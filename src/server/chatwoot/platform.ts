import "server-only";
import { randomBytes } from "node:crypto";
import type { AppConfig } from "@/server/config";
import { encryptSecret, newToken, parseEncryptionKey } from "@/server/crypto/secretbox";
import type { Db } from "@/server/supabase/clients";

/**
 * Automatische Einrichtung der Team-Inbox für ein neues Studio über die Chatwoot Platform API
 * (Community Edition, kein Enterprise): Account, Inhaber·in als Administrator, Agent Bot mit
 * Webhook auf unsere App, Verknüpfung in chatwoot_links.
 * Kanäle (WhatsApp via Embedded Signup, Instagram, Messenger, Widget) werden danach in der Inbox verbunden.
 */
export type ProvisionResult =
  | { ok: true; mode: "demo" | "chatwoot"; accountId: number; inboxUrl: string | null; ownerInvited: boolean }
  | { ok: false; error: string };

type PlatformDeps = { fetch?: typeof fetch };

class PlatformError extends Error {}

export async function provisionChatwoot(
  db: Db,
  config: AppConfig,
  studio: { id: string; name: string },
  owner: { email: string; name: string },
  deps: PlatformDeps = {},
): Promise<ProvisionResult> {
  const { data: existing } = await db.from("chatwoot_links").select("account_id").eq("studio_id", studio.id).maybeSingle();
  if (existing) return { ok: false, error: "Die Team-Inbox ist bereits verbunden." };

  const key = parseEncryptionKey(config.encryptionKey);
  const webhook = newToken();
  const webhookUrl = `${config.baseUrl}/api/channels/chatwoot/${webhook.token}`;

  // Demo: Verknüpfung ohne echte Inbox (Antworten werden simuliert zugestellt)
  if (config.isDemo || !config.chatwoot.platformToken || !config.chatwoot.baseUrl) {
    if (!config.isDemo) return { ok: false, error: "Automatische Einrichtung noch nicht verfügbar (CHATWOOT_PLATFORM_TOKEN fehlt)." };
    const accountId = 800_000_000 + Number.parseInt(randomBytes(3).toString("hex"), 16);
    const { error } = await db.from("chatwoot_links").insert({ studio_id: studio.id, account_id: accountId, webhook_token_hash: webhook.hash });
    if (error) return { ok: false, error: "Verknüpfung fehlgeschlagen." };
    return { ok: true, mode: "demo", accountId, inboxUrl: null, ownerInvited: false };
  }
  if (!key) return { ok: false, error: "APP_ENCRYPTION_KEY fehlt." };

  const f = deps.fetch ?? fetch;
  const base = `${config.chatwoot.baseUrl}/platform/api/v1`;
  const call = async <T>(path: string, body: unknown): Promise<T> => {
    const res = await f(`${base}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", api_access_token: config.chatwoot.platformToken! },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
      cache: "no-store",
    });
    if (!res.ok) throw new PlatformError(`Platform ${path.replace(/\d+/g, ":id")} → ${res.status}`);
    return (await res.json()) as T;
  };

  try {
    const account = await call<{ id: number }>("/accounts", { name: studio.name.slice(0, 100), locale: "de" });
    let ownerInvited = false;
    try {
      const user = await call<{ id: number }>("/users", {
        name: owner.name.slice(0, 80),
        email: owner.email,
        // Zufallspasswort – die Inhaber·in setzt über „Passwort vergessen“ ein eigenes
        password: `Tr-${randomBytes(18).toString("base64url")}!9a`,
      });
      await call(`/accounts/${account.id}/account_users`, { user_id: user.id, role: "administrator" });
      ownerInvited = true;
    } catch {
      // E-Mail existiert bereits in der Inbox (z. B. zweites Studio) → Zuordnung durch den Betreiber
      ownerInvited = false;
    }
    const bot = await call<{ id: number; access_token?: string | { token?: string }; secret?: string }>("/agent_bots", {
      name: "Tresen Assistenz",
      description: "KI-Assistenz (Tresen AI)",
      outgoing_url: webhookUrl,
      account_id: account.id,
    });
    const botToken = typeof bot.access_token === "string" ? bot.access_token : bot.access_token?.token;
    const { error } = await db.from("chatwoot_links").insert({
      studio_id: studio.id,
      account_id: account.id,
      agent_bot_id: bot.id,
      webhook_token_hash: webhook.hash,
      bot_token_ciphertext: botToken ? encryptSecret(botToken, key) : null,
      webhook_secret_ciphertext: bot.secret ? encryptSecret(bot.secret, key) : null,
    });
    if (error) return { ok: false, error: "Verknüpfung fehlgeschlagen." };
    await db.from("audit_events").insert({ studio_id: studio.id, actor_type: "system", action: "channels.chatwoot_provisioned", details: { account_id: account.id, owner_invited: ownerInvited } });
    return {
      ok: true,
      mode: "chatwoot",
      accountId: account.id,
      inboxUrl: `${config.chatwoot.publicUrl}/app/accounts/${account.id}/settings/inboxes/new`,
      ownerInvited,
    };
  } catch (e) {
    return { ok: false, error: e instanceof PlatformError ? "Die Team-Inbox ist gerade nicht erreichbar. Bitte später erneut versuchen." : "Einrichtung fehlgeschlagen." };
  }
}
