"use server";

import { randomInt, randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { log } from "@/server/log";
import { channelForSource } from "@/domain/labels";
import { handleCustomerMessage, type EngineOutcome } from "@/server/assistant/engine";
import { AuthorizationError, requireStaff, type StaffContext } from "@/server/auth/context";
import { rateLimit } from "@/server/rate-limit";
import { createServiceClient } from "@/server/supabase/clients";

export type ActionResult<T = undefined> = { ok: true; data?: T } | { ok: false; error: string };

const uuid = z.uuid();

async function guarded<T>(fn: (ctx: StaffContext) => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  try {
    const ctx = await requireStaff();
    return await fn(ctx);
  } catch (e) {
    if (e instanceof AuthorizationError) return { ok: false, error: e.message };
    log.error("action.failed", { error: e instanceof Error ? e : new Error("unbekannt"), area: "inbox" });
    return { ok: false, error: "Die Aktion konnte nicht ausgeführt werden." };
  }
}

async function limited(ctx: StaffContext, key: string, limit: number) {
  return (await rateLimit(`${key}:${ctx.userId}`, limit, 60_000)).ok;
}

async function callConversationRpc(
  name: "staff_take_over" | "staff_return_to_ai" | "staff_close_conversation",
  conversationId: string,
): Promise<ActionResult> {
  return guarded(async (ctx) => {
    const id = uuid.safeParse(conversationId);
    if (!id.success) return { ok: false, error: "Ungültiges Gespräch." };
    if (!(await limited(ctx, "conv-action", 60))) return { ok: false, error: "Zu viele Aktionen. Bitte kurz warten." };
    const { error } = await ctx.db.rpc(name, { p_conversation_id: id.data });
    if (error) return { ok: false, error: "Gespräch nicht gefunden oder keine Berechtigung." };
    revalidatePath("/gespraeche");
    revalidatePath("/");
    return { ok: true };
  });
}

export async function takeOverConversation(conversationId: string) {
  return callConversationRpc("staff_take_over", conversationId);
}

export async function returnConversationToAi(conversationId: string) {
  return callConversationRpc("staff_return_to_ai", conversationId);
}

export async function closeConversation(conversationId: string) {
  return callConversationRpc("staff_close_conversation", conversationId);
}

const staffMessageSchema = z.object({ conversationId: uuid, body: z.string().trim().min(1).max(2000) });

export async function sendStaffMessage(input: { conversationId: string; body: string }): Promise<ActionResult> {
  return guarded(async (ctx) => {
    const parsed = staffMessageSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Bitte eine Nachricht (max. 2000 Zeichen) eingeben." };
    if (!(await limited(ctx, "staff-msg", 30))) return { ok: false, error: "Zu viele Nachrichten. Bitte kurz warten." };
    const { error } = await ctx.db.rpc("staff_send_message", {
      p_conversation_id: parsed.data.conversationId,
      p_body: parsed.data.body,
    });
    if (error) return { ok: false, error: "Nachricht konnte nicht gesendet werden." };
    // Versand über WhatsApp folgt mit dem Kanal-Adapter; im Simulator ist die Nachricht sofort sichtbar.
    revalidatePath("/gespraeche");
    return { ok: true };
  });
}

const notesSchema = z.object({ contactId: uuid, notes: z.string().max(2000) });

export async function updateContactNotes(input: { contactId: string; notes: string }): Promise<ActionResult> {
  return guarded(async (ctx) => {
    const parsed = notesSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Notizen dürfen höchstens 2000 Zeichen haben." };
    const { data, error } = await ctx.db
      .from("contacts")
      .update({ notes: parsed.data.notes })
      .eq("business_id", ctx.businessId)
      .eq("id", parsed.data.contactId)
      .select("id");
    if (error || !data?.length) return { ok: false, error: "Kontakt nicht gefunden." };
    revalidatePath("/gespraeche");
    return { ok: true };
  });
}

// ── Simulator ────────────────────────────────────────────────────────────

/**
 * Simulator/Testchat: in Demo und Entwicklung für alle, in Produktion für Inhaber·in/Admin.
 * Simuliert wird nur in rein lokalen Gesprächen (ohne Chatwoot) – es verlässt keine Nachricht das System.
 */
function simulatorAllowed(ctx: StaffContext) {
  return ctx.config.isDemo || process.env.NODE_ENV !== "production" || ctx.role === "owner" || ctx.role === "admin";
}

const simSchema = z.object({ conversationId: uuid, text: z.string().trim().min(1).max(1000) });

/**
 * Simuliert eine eingehende WhatsApp-Nachricht. Nach Prüfung von Sitzung und Betriebszugehörigkeit
 * läuft die Verarbeitung wie beim künftigen Webhook mit dem Service-Client – begrenzt auf ctx.businessId.
 */
export async function simulateCustomerMessage(input: { conversationId: string; text: string }): Promise<ActionResult<{ outcome: EngineOutcome }>> {
  return guarded(async (ctx) => {
    if (!simulatorAllowed(ctx)) return { ok: false, error: "Der Simulator ist in dieser Umgebung deaktiviert." };
    const parsed = simSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Bitte eine Nachricht (max. 1000 Zeichen) eingeben." };
    if (!(await limited(ctx, "simulator", 30))) return { ok: false, error: "Zu viele Nachrichten. Bitte kurz warten." };

    // Zugehörigkeit über RLS prüfen, bevor der Service-Client verwendet wird
    const { data: conv } = await ctx.db
      .from("conversations")
      .select("id, chatwoot_conversation_id")
      .eq("business_id", ctx.businessId)
      .eq("id", parsed.data.conversationId)
      .maybeSingle();
    if (!conv) return { ok: false, error: "Gespräch nicht gefunden." };
    if (conv.chatwoot_conversation_id) return { ok: false, error: "Echte Kanal-Gespräche können nicht simuliert werden." };

    const outcome = await handleCustomerMessage(
      { db: createServiceClient(), config: ctx.config },
      {
        businessId: ctx.businessId,
        conversationId: conv.id,
        text: parsed.data.text,
        provider: "simulator",
        externalId: `sim:${randomUUID()}`,
      },
    );
    revalidatePath("/gespraeche");
    revalidatePath("/");
    return { ok: true, data: { outcome } };
  });
}

const FIRST = ["Nina", "Lukas", "Hannah", "Moritz", "Clara", "Jan", "Mila", "Tim", "Lina", "Noah", "Ida", "Elias"];
const LAST = ["Vogel", "Schulz", "Keller", "Brandt", "Lorenz", "Busch", "Seidel", "Kraus", "Frank", "Arnold"];
const sourceSchema = z.enum(["website", "instagram_form", "import", "whatsapp_link"]);

/** Legt einen fiktiven Testkontakt mit leerem Gespräch an (nur Simulator). */
export async function createSimulatedConversation(source: string): Promise<ActionResult<{ conversationId: string }>> {
  return guarded(async (ctx) => {
    if (!simulatorAllowed(ctx)) return { ok: false, error: "Der Simulator ist in dieser Umgebung deaktiviert." };
    const parsedSource = sourceSchema.safeParse(source);
    if (!parsedSource.success) return { ok: false, error: "Ungültige Quelle." };
    if (!(await limited(ctx, "sim-contact", 30))) return { ok: false, error: "Zu viele neue Kontakte. Bitte kurz warten." };

    const db = createServiceClient();
    for (let attempt = 0; attempt < 5; attempt++) {
      const name = `${FIRST[randomInt(FIRST.length)]} ${LAST[randomInt(LAST.length)]} (Test ${randomInt(100, 1000)})`;
      // Fiktiver Rufnummernbereich für Medienproduktionen (+49 30 23125 xxx)
      const phone = `+493023125${String(randomInt(100, 1000)).padStart(3, "0")}`;
      const { data: contact, error } = await db
        .from("contacts")
        .insert({ business_id: ctx.businessId, display_name: name, phone, source: parsedSource.data, notes: "Simulierter Testkontakt", is_test: true })
        .select("id")
        .single();
      if (error) continue;
      const { data: conv, error: convErr } = await db
        .from("conversations")
        .insert({ business_id: ctx.businessId, contact_id: contact.id, channel: channelForSource(parsedSource.data) })
        .select("id")
        .single();
      if (convErr) return { ok: false, error: "Gespräch konnte nicht angelegt werden." };
      await db.from("audit_events").insert({
        business_id: ctx.businessId,
        actor_type: "staff",
        actor_user_id: ctx.userId,
        action: "simulator.contact_created",
        entity_type: "contact",
        entity_id: contact.id,
      });
      revalidatePath("/gespraeche");
      return { ok: true, data: { conversationId: conv.id } };
    }
    return { ok: false, error: "Kontakt konnte nicht angelegt werden." };
  });
}
