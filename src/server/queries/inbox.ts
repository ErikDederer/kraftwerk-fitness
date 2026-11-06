import "server-only";
import type { ConversationStatus } from "@/domain/labels";
import type { StaffContext } from "@/server/auth/context";

/** Alle Abfragen laufen mit dem Nutzer-Client (RLS) und zusätzlich mit business_id-Filter. */

export type ConversationListItem = {
  id: string;
  status: ConversationStatus;
  lastMessageAt: string;
  contactName: string;
  source: string;
  lifecycle: string;
  preview: string;
  previewRole: string;
  handoffReason: string | null;
};

export async function listConversations(
  ctx: StaffContext,
  filter: { q?: string; status?: ConversationStatus },
): Promise<ConversationListItem[]> {
  let query = ctx.db
    .from("conversations")
    .select("id, status, last_message_at, handoff_reason, contacts!inner(display_name, source, lifecycle)")
    .eq("business_id", ctx.businessId)
    .order("last_message_at", { ascending: false })
    .limit(100);
  if (filter.status) query = query.eq("status", filter.status);
  if (filter.q) query = query.ilike("contacts.display_name", `%${filter.q.replace(/[%_\\]/g, "")}%`);
  const { data, error } = await query;
  if (error) throw new Error("Gespräche konnten nicht geladen werden");
  const ids = (data ?? []).map((c) => c.id);

  const previews = new Map<string, { body: string; role: string }>();
  if (ids.length) {
    const { data: msgs } = await ctx.db
      .from("messages")
      .select("conversation_id, body, role, created_at, meta")
      .eq("business_id", ctx.businessId)
      .in("conversation_id", ids)
      .neq("role", "system")
      .order("created_at", { ascending: false })
      .limit(600);
    for (const m of msgs ?? []) if (!previews.has(m.conversation_id)) previews.set(m.conversation_id, { body: m.body, role: isCampaign(m.meta) ? "campaign" : m.role });
  }

  return (data ?? []).map((c) => ({
    id: c.id,
    status: c.status as ConversationStatus,
    lastMessageAt: c.last_message_at,
    contactName: c.contacts.display_name,
    source: c.contacts.source,
    lifecycle: c.contacts.lifecycle,
    preview: previews.get(c.id)?.body ?? "",
    previewRole: previews.get(c.id)?.role ?? "",
    handoffReason: c.handoff_reason,
  }));
}

/** Kampagnen-Nachrichten (Vorlagen) tragen meta.kind = "campaign" */
function isCampaign(meta: unknown) {
  return (meta as Record<string, unknown> | null)?.kind === "campaign";
}

export type ThreadMessage = {
  id: string;
  role: "customer" | "assistant" | "staff" | "system";
  body: string;
  createdAt: string;
  authorName: string | null;
  possibleHealthData: boolean;
  /** Vorlage aus „Kunden zurückholen“ statt einer Antwort der Assistentin */
  campaign: boolean;
};

export async function getConversationDetail(ctx: StaffContext, conversationId: string) {
  const { data: conv } = await ctx.db
    .from("conversations")
    .select("id, status, handoff_reason, assigned_user_id, contact_id, created_at, chatwoot_conversation_id, channel")
    .eq("business_id", ctx.businessId)
    .eq("id", conversationId)
    .maybeSingle();
  if (!conv) return null;

  const [messages, contact, staff, membership, appointments, permissions, followups] = await Promise.all([
    ctx.db
      .from("messages")
      .select("id, role, body, created_at, author_user_id, meta")
      .eq("business_id", ctx.businessId)
      .eq("conversation_id", conversationId)
      .order("created_at", { ascending: true })
      .limit(500),
    ctx.db
      .from("contacts")
      .select("id, display_name, phone, source, lifecycle, notes, created_at, anonymized_at")
      .eq("business_id", ctx.businessId)
      .eq("id", conv.contact_id)
      .single(),
    ctx.db.from("staff_memberships").select("user_id, display_name").eq("business_id", ctx.businessId),
    ctx.db
      .from("membership_flows")
      .select("status, plan_code, link_sent_at, completed_at")
      .eq("business_id", ctx.businessId)
      .eq("contact_id", conv.contact_id)
      .maybeSingle(),
    ctx.db
      .from("appointments")
      .select("id, starts_at, ends_at, is_test, trainers(name), services(name)")
      .eq("business_id", ctx.businessId)
      .eq("contact_id", conv.contact_id)
      .eq("status", "confirmed")
      .gte("ends_at", new Date().toISOString())
      .order("starts_at", { ascending: true })
      .limit(3),
    ctx.db
      .from("communication_permissions")
      .select("kind, status, source, updated_at, consent_method, consent_note, consent_at")
      .eq("business_id", ctx.businessId)
      .eq("contact_id", conv.contact_id),
    ctx.db
      .from("scheduled_followups")
      .select("id, status, status_reason, due_at, sent_at")
      .eq("business_id", ctx.businessId)
      .eq("contact_id", conv.contact_id),
  ]);

  // Hinweis: Das Team sieht Namen aller Kolleg·innen nur, wenn RLS das erlaubt (Admin);
  // sonst wird der eigene Name bzw. „Team“ angezeigt.
  const names = new Map((staff.data ?? []).map((s) => [s.user_id, s.display_name]));
  names.set(ctx.userId, ctx.displayName);

  return {
    conversation: {
      id: conv.id,
      status: conv.status as ConversationStatus,
      handoffReason: conv.handoff_reason,
      assignedToMe: conv.assigned_user_id === ctx.userId,
      assignedName: conv.assigned_user_id ? (names.get(conv.assigned_user_id) ?? "Team") : null,
      chatwootConversationId: conv.chatwoot_conversation_id,
      channel: conv.channel,
    },
    messages: (messages.data ?? []).map<ThreadMessage>((m) => ({
      id: m.id,
      role: m.role as ThreadMessage["role"],
      body: m.body,
      createdAt: m.created_at,
      authorName: m.author_user_id ? (names.get(m.author_user_id) ?? "Team") : null,
      possibleHealthData: Boolean((m.meta as Record<string, unknown> | null)?.possible_health_data),
      campaign: isCampaign(m.meta),
    })),
    contact: contact.data!,
    membership: membership.data,
    appointments: (appointments.data ?? []).map((a) => ({
      id: a.id,
      startsAt: a.starts_at,
      endsAt: a.ends_at,
      trainer: a.trainers?.name ?? "",
      service: a.services?.name ?? "",
      isTest: a.is_test,
    })),
    permissions: permissions.data ?? [],
    followups: followups.data ?? [],
  };
}

export type ConversationDetail = NonNullable<Awaited<ReturnType<typeof getConversationDetail>>>;
