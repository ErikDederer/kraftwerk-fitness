"use server";

import { publicDemoBlock } from "@/server/demo/public-demo";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { defaultClientFactory, findLinkByBusiness } from "@/server/chatwoot/links";
import { deliverOutbox } from "@/server/chatwoot/outbox";
import { AuthorizationError, requireStaff, type StaffContext } from "@/server/auth/context";
import { encryptSecret, newToken, parseEncryptionKey, sha256Hex } from "@/server/crypto/secretbox";
import { MCP_TOKEN_PREFIX } from "@/server/mcp/auth";
import { rateLimit } from "@/server/rate-limit";
import { createServiceClient } from "@/server/supabase/clients";
import type { ActionResult } from "./inbox";

/**
 * Verwaltung der Chatwoot-Anbindung – nur Inhaber·in/Admin.
 * Schreibzugriffe laufen nach der Rollenprüfung über den Service-Client, weil Geheimnisse
 * (verschlüsselter Bot-Token, Hash des Webhook-Tokens) für Nutzer nicht les- oder schreibbar sind.
 */
async function admin<T>(fn: (ctx: StaffContext) => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  try {
    const ctx = await requireStaff(["owner", "admin"]);
    if (!(await rateLimit(`channels:${ctx.userId}`, 20, 60_000)).ok) return { ok: false, error: "Zu viele Änderungen. Bitte kurz warten." };
    return await fn(ctx);
  } catch (e) {
    if (e instanceof AuthorizationError) return { ok: false, error: e.message };
    return { ok: false, error: "Aktion fehlgeschlagen." };
  }
}

const optionalId = z
  .union([z.literal(""), z.coerce.number().int().positive()])
  .transform((v) => (v === "" ? null : v));

const linkSchema = z.object({
  accountId: z.coerce.number().int().positive({ error: "Account-ID muss eine positive Zahl sein" }),
  handoffTeamId: optionalId,
  handoffLabel: z.string().trim().regex(/^[a-z0-9_-]{1,40}$/, { error: "Label: Kleinbuchstaben, Ziffern, - oder _" }),
  botToken: z.string().trim().max(200).optional(),
  webhookSecret: z.string().trim().max(200).optional(),
  whatsappInboxId: optionalId.optional(),
  apiToken: z.string().trim().max(200).optional(),
});

export type LinkInput = z.input<typeof linkSchema>;

/** Speichert/ändert die Verknüpfung. Gibt beim ersten Anlegen das Webhook-Token einmalig zurück. */
export async function saveChatwootLink(input: LinkInput): Promise<ActionResult<{ webhookToken?: string }>> {
  // In der öffentlichen Demo gesperrt (wirkt nach außen, verändert Konten oder nimmt echte Daten auf)
  const demoBlock = publicDemoBlock();
  if (demoBlock) return demoBlock;
  return admin(async (ctx) => {
    const parsed = linkSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Ungültige Angaben." };
    const v = parsed.data;
    const key = parseEncryptionKey(ctx.config.encryptionKey);
    if ((v.botToken || v.webhookSecret || v.apiToken) && !key) {
      return { ok: false, error: "APP_ENCRYPTION_KEY fehlt – Zugangsdaten können nicht sicher gespeichert werden." };
    }

    const db = createServiceClient();
    const existing = await findLinkByBusiness(db, ctx.businessId);
    const secrets: Record<string, string> = {};
    if (v.botToken && key) secrets.bot_token_ciphertext = encryptSecret(v.botToken, key);
    if (v.webhookSecret && key) secrets.webhook_secret_ciphertext = encryptSecret(v.webhookSecret, key);
    if (v.apiToken && key) secrets.api_token_ciphertext = encryptSecret(v.apiToken, key);
    const base = {
      account_id: v.accountId,
      handoff_team_id: v.handoffTeamId,
      handoff_label: v.handoffLabel,
      whatsapp_inbox_id: v.whatsappInboxId ?? null,
      ...secrets,
    };

    let webhookToken: string | undefined;
    if (existing) {
      const { error } = await db.from("chatwoot_links").update(base).eq("business_id", ctx.businessId);
      if (error) return { ok: false, error: error.code === "23505" ? "Dieser Chatwoot-Account ist bereits einem anderen Betrieb zugeordnet." : "Speichern nicht möglich." };
    } else {
      const t = newToken();
      webhookToken = t.token;
      const { error } = await db.from("chatwoot_links").insert({ business_id: ctx.businessId, webhook_token_hash: t.hash, ...base });
      if (error) return { ok: false, error: error.code === "23505" ? "Dieser Chatwoot-Account ist bereits einem anderen Betrieb zugeordnet." : "Speichern nicht möglich." };
    }
    await db.from("audit_events").insert({
      business_id: ctx.businessId,
      actor_type: "staff",
      actor_user_id: ctx.userId,
      action: existing ? "channels.chatwoot_updated" : "channels.chatwoot_linked",
      details: { account_id: v.accountId, token_changed: Boolean(v.botToken), secret_changed: Boolean(v.webhookSecret) },
    });
    revalidatePath("/einstellungen");
    return { ok: true, data: { webhookToken } };
  });
}

/** Erzeugt ein neues Webhook-Token (das alte wird sofort ungültig). */
export async function rotateWebhookToken(): Promise<ActionResult<{ webhookToken: string }>> {
  // In der öffentlichen Demo gesperrt (wirkt nach außen, verändert Konten oder nimmt echte Daten auf)
  const demoBlock = publicDemoBlock();
  if (demoBlock) return demoBlock;
  return admin(async (ctx) => {
    const db = createServiceClient();
    const t = newToken();
    const { data, error } = await db
      .from("chatwoot_links")
      .update({ webhook_token_hash: t.hash })
      .eq("business_id", ctx.businessId)
      .select("business_id");
    if (error || !data?.length) return { ok: false, error: "Keine Verknüpfung vorhanden." };
    await db.from("audit_events").insert({ business_id: ctx.businessId, actor_type: "staff", actor_user_id: ctx.userId, action: "channels.webhook_rotated" });
    revalidatePath("/einstellungen");
    return { ok: true, data: { webhookToken: t.token } };
  });
}

export async function setChatwootLinkStatus(status: "active" | "disabled"): Promise<ActionResult> {
  // In der öffentlichen Demo gesperrt (wirkt nach außen, verändert Konten oder nimmt echte Daten auf)
  const demoBlock = publicDemoBlock();
  if (demoBlock) return demoBlock;
  return admin(async (ctx) => {
    if (status !== "active" && status !== "disabled") return { ok: false, error: "Ungültiger Status." };
    const db = createServiceClient();
    const { data, error } = await db.from("chatwoot_links").update({ status }).eq("business_id", ctx.businessId).select("business_id");
    if (error || !data?.length) return { ok: false, error: "Keine Verknüpfung vorhanden." };
    await db.from("audit_events").insert({ business_id: ctx.businessId, actor_type: "staff", actor_user_id: ctx.userId, action: `channels.chatwoot_${status}` });
    revalidatePath("/einstellungen");
    return { ok: true };
  });
}

/** Startet die Zustellung ausstehender Antworten sofort (sonst übernimmt der Scheduler). */
export async function deliverPendingNow(): Promise<ActionResult<{ sent: number; failed: number }>> {
  return admin(async (ctx) => {
    const db = createServiceClient();
    const link = await findLinkByBusiness(db, ctx.businessId);
    if (!link) return { ok: false, error: "Keine Verknüpfung vorhanden." };
    const client = defaultClientFactory(ctx.config)(link);
    if (!client) return { ok: false, error: "Chatwoot-API nicht konfiguriert (CHATWOOT_BASE_URL, Bot-Token, APP_ENCRYPTION_KEY)." };
    const r = await deliverOutbox(db, link, client);
    revalidatePath("/einstellungen");
    return { ok: true, data: { sent: r.sent, failed: r.failed + r.actionsFailed } };
  });
}

// ── MCP-Zugänge ──────────────────────────────────────────────────────────
const mcpTokenSchema = z.object({ name: z.string().trim().min(1).max(60), write: z.boolean() });

/** Erzeugt ein MCP-Token für den aktiven Betrieb; das Token wird nur jetzt einmal angezeigt. */
export async function createMcpToken(input: { name: string; write: boolean }): Promise<ActionResult<{ token: string }>> {
  // In der öffentlichen Demo gesperrt (wirkt nach außen, verändert Konten oder nimmt echte Daten auf)
  const demoBlock = publicDemoBlock();
  if (demoBlock) return demoBlock;
  return admin(async (ctx) => {
    const parsed = mcpTokenSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Bitte einen Namen (max. 60 Zeichen) angeben." };
    const db = createServiceClient();
    const { count } = await db.from("mcp_tokens").select("id", { count: "exact", head: true }).eq("business_id", ctx.businessId).is("revoked_at", null);
    if ((count ?? 0) >= 10) return { ok: false, error: "Höchstens 10 aktive Zugänge je Betrieb." };
    const t = newToken();
    const token = `${MCP_TOKEN_PREFIX}${t.token}`;
    const { error } = await db.from("mcp_tokens").insert({
      business_id: ctx.businessId,
      name: parsed.data.name,
      token_hash: sha256Hex(token),
      scopes: parsed.data.write ? ["read", "write"] : ["read"],
      created_by: ctx.userId,
    });
    if (error) return { ok: false, error: "Zugang konnte nicht angelegt werden." };
    await db.from("audit_events").insert({ business_id: ctx.businessId, actor_type: "staff", actor_user_id: ctx.userId, action: "mcp.token_created", details: { write: parsed.data.write } });
    revalidatePath("/einstellungen");
    return { ok: true, data: { token } };
  });
}

export async function revokeMcpToken(tokenId: string): Promise<ActionResult> {
  // In der öffentlichen Demo gesperrt (wirkt nach außen, verändert Konten oder nimmt echte Daten auf)
  const demoBlock = publicDemoBlock();
  if (demoBlock) return demoBlock;
  return admin(async (ctx) => {
    if (!z.uuid().safeParse(tokenId).success) return { ok: false, error: "Ungültiger Zugang." };
    const db = createServiceClient();
    const { data } = await db
      .from("mcp_tokens")
      .update({ revoked_at: new Date().toISOString() })
      .eq("business_id", ctx.businessId)
      .eq("id", tokenId)
      .is("revoked_at", null)
      .select("id");
    if (!data?.length) return { ok: false, error: "Zugang nicht gefunden." };
    await db.from("audit_events").insert({ business_id: ctx.businessId, actor_type: "staff", actor_user_id: ctx.userId, action: "mcp.token_revoked", entity_type: "mcp_token", entity_id: tokenId });
    revalidatePath("/einstellungen");
    return { ok: true };
  });
}
