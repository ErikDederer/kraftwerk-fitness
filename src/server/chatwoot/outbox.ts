import "server-only";
import type { Db } from "@/server/supabase/clients";
import type { ChatwootClient, MessageTemplateRef } from "./client";
import type { ChatwootLink } from "./links";

export type OutboxResult = { sent: number; failed: number; actions: number; actionsFailed: number };

/** Vorlage aus den Metadaten einer Nachricht (vom Server gesetzt, z. B. Terminerinnerung außerhalb des Fensters). */
function templateOf(meta: unknown): MessageTemplateRef | undefined {
  const t = (meta as { template?: Partial<MessageTemplateRef> } | null)?.template;
  if (!t || typeof t.name !== "string" || typeof t.language !== "string" || typeof t.category !== "string" || !Array.isArray(t.params)) return undefined;
  return { name: t.name, language: t.language, category: t.category, params: t.params.map(String) };
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message.slice(0, 300) : "Unbekannter Fehler";
}

/**
 * Stellt ausstehende Antworten eines Betriebs über Chatwoot zu und führt danach vorgemerkte
 * Aktionen aus (Übergabe: Notiz, Label, Team, Status „open“). Mehrfache parallele Läufe sind sicher
 * (Sperre in der Datenbank). Fehler werden mit Backoff erneut versucht (Scheduler).
 */
export async function deliverOutbox(db: Db, link: ChatwootLink, client: ChatwootClient | null): Promise<OutboxResult> {
  const result: OutboxResult = { sent: 0, failed: 0, actions: 0, actionsFailed: 0 };
  if (!client || link.status !== "active") return result;
  const businessId = link.businessId;

  for (let round = 0; round < 5; round++) {
    const { data: batch, error } = await db.rpc("outbox_claim_messages", { p_business_id: businessId, p_limit: 20 });
    if (error || !batch?.length) break;
    for (const m of batch) {
      try {
        if (!m.chatwoot_conversation_id) throw new Error("Gespräch ohne Chatwoot-Zuordnung");
        const template = templateOf(m.meta);
        const { id } = await client.sendMessage(Number(m.chatwoot_conversation_id), m.body, template ? { template } : undefined);
        await db.rpc("outbox_complete_message", {
          p_business_id: businessId,
          p_message_id: m.message_id,
          p_ok: true,
          p_external_id: String(id),
          p_error: "",
        });
        result.sent++;
      } catch (e) {
        await db.rpc("outbox_complete_message", {
          p_business_id: businessId,
          p_message_id: m.message_id,
          p_ok: false,
          p_external_id: "",
          p_error: errorText(e),
        });
        result.failed++;
      }
    }
  }

  const { data: actions } = await db.rpc("outbox_claim_actions", { p_business_id: businessId, p_limit: 20 });
  for (const a of actions ?? []) {
    try {
      const conv = Number(a.chatwoot_conversation_id);
      if (a.kind === "handoff") {
        const reason = String((a.payload as { reason?: string } | null)?.reason ?? "").slice(0, 300);
        await client.sendMessage(conv, `Übergabe durch die Assistenz: ${reason || "ohne Angabe"}`, { private: true });
        await client.addLabels(conv, [link.handoffLabel]);
        if (link.handoffTeamId) await client.assignTeam(conv, link.handoffTeamId);
        await client.toggleStatus(conv, "open");
      }
      await db.rpc("outbox_complete_action", { p_business_id: businessId, p_action_id: a.action_id, p_ok: true, p_error: "" });
      result.actions++;
    } catch (e) {
      await db.rpc("outbox_complete_action", {
        p_business_id: businessId,
        p_action_id: a.action_id,
        p_ok: false,
        p_error: errorText(e),
      });
      result.actionsFailed++;
    }
  }
  return result;
}
