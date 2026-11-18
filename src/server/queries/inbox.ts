import { maskName, maskText } from "@/domain/presentation";
import { presentationMode } from "@/server/presentation";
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

/** Seitengröße der Gesprächsliste (weitere Seiten per Cursor beim Scrollen). */
export const CONVERSATION_PAGE = 50;
/** Seitengröße des Verlaufs: zuerst die letzten 50, ältere beim Hochscrollen. */
export const MESSAGE_PAGE = 50;

/** Cursor für Keyset-Pagination: „<timestamptz>|<uuid>“ – kein OFFSET, stabil bei neuen Einträgen. */
export function encodeCursor(at: string, id: string) {
  return `${at}|${id}`;
}
export function decodeCursor(cursor: string | null | undefined): { at: string; id: string } | null {
  if (!cursor) return null;
  const m = /^(\d{4}-\d{2}-\d{2}T[\d:.]+(?:Z|[+-]\d{2}:?\d{2})?)\|([0-9a-f-]{36})$/i.exec(cursor);
  return m ? { at: m[1], id: m[2] } : null;
}
/** Für PostgREST-Filter: Zeitstempel in Anführungszeichen (enthält „+“ und „:“). */
const q = (v: string) => `"${v.replace(/"/g, "")}"`;

export async function listConversations(
  ctx: StaffContext,
  filter: { q?: string; status?: ConversationStatus; cursor?: string | null; test?: boolean },
): Promise<{ items: ConversationListItem[]; nextCursor: string | null }> {
  let query = ctx.db
    .from("conversations")
    .select("id, status, last_message_at, handoff_reason, last_message_preview, last_message_role, contacts!inner(display_name, source, lifecycle)")
    .eq("business_id", ctx.businessId)
    .order("last_message_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(CONVERSATION_PAGE + 1);
  if (filter.status) query = query.eq("status", filter.status);
  // Testgespräche (Testchat/Simulator) nur im Filter „Test“ – sonst mischen sie sich unter echte Kund·innen
  query = query.eq("contacts.is_test", filter.test === true);
  if (filter.q) query = query.ilike("contacts.display_name", `%${filter.q.replace(/[%_\\]/g, "")}%`);
  const after = decodeCursor(filter.cursor);
  if (after) query = query.or(`last_message_at.lt.${q(after.at)},and(last_message_at.eq.${q(after.at)},id.lt.${after.id})`);
  const { data, error } = await query;
  if (error) throw new Error("Gespräche konnten nicht geladen werden");
  const rows = data ?? [];
  const hide = await presentationMode();
  const page = rows.slice(0, CONVERSATION_PAGE);
  const last = page.at(-1);
  return {
    items: page.map((c) => ({
      id: c.id,
      status: c.status as ConversationStatus,
      lastMessageAt: c.last_message_at,
      contactName: hide ? maskName(c.contacts.display_name) : c.contacts.display_name,
      source: c.contacts.source,
      lifecycle: c.contacts.lifecycle,
      preview: hide ? maskText(c.last_message_preview, [c.contacts.display_name]) : c.last_message_preview,
      previewRole: c.last_message_role,
      handoffReason: c.handoff_reason,
    })),
    nextCursor: rows.length > CONVERSATION_PAGE && last ? encodeCursor(last.last_message_at, last.id) : null,
  };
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
  /** Keyset-Cursor (created_at|id) dieser Nachricht */
  cursor: string;
  authorName: string | null;
  possibleHealthData: boolean;
  /** Vorlage aus „Kunden zurückholen“ statt einer Antwort der Assistentin */
  campaign: boolean;
};

export async function getConversationDetail(ctx: StaffContext, conversationId: string) {
  const { data: conv } = await ctx.db
    .from("conversations")
    .select("id, status, handoff_reason, assigned_user_id, contact_id, created_at, chatwoot_conversation_id, channel, language")
    .eq("business_id", ctx.businessId)
    .eq("id", conversationId)
    .maybeSingle();
  if (!conv) return null;

  const hide = await presentationMode();
  const [messages, contact, staff, membership, bookings, permissions, followups] = await Promise.all([
    ctx.db.rpc("messages_page", { p_conversation_id: conversationId, p_limit: MESSAGE_PAGE + 1 }),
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
      .from("bookings")
      .select("id, starts_at, ends_at, is_test, resources(name), services(name)")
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
      language: conv.language,
    },
    messages: (messages.data ?? []).slice(0, MESSAGE_PAGE).reverse().map((m) => toThreadMessage(m, names, hide ? [contact.data?.display_name] : undefined)),
    /** Cursor für ältere Nachrichten (null = Anfang des Verlaufs erreicht) */
    olderCursor: (messages.data ?? []).length > MESSAGE_PAGE ? cursorOf((messages.data ?? [])[MESSAGE_PAGE - 1]) : null,
    contact: hide
      ? { ...contact.data!, display_name: maskName(contact.data!.display_name), phone: contact.data!.phone ? "[Telefon]" : null, notes: maskText(contact.data!.notes, [contact.data!.display_name]) }
      : contact.data!,
    membership: membership.data,
    bookings: (bookings.data ?? []).map((a) => ({
      id: a.id,
      startsAt: a.starts_at,
      endsAt: a.ends_at,
      resource: a.resources?.name ?? "",
      service: a.services?.name ?? "",
      isTest: a.is_test,
    })),
    permissions: permissions.data ?? [],
    followups: followups.data ?? [],
  };
}

type MessageRow = { id: string; role: string; body: string; created_at: string; author_user_id: string | null; meta: unknown };

function cursorOf(m: MessageRow) {
  return encodeCursor(m.created_at, m.id);
}

/** `maskNames` gesetzt = Präsentationsmodus: Name der Person, Telefonnummern und Adressen im Text ausblenden */
function toThreadMessage(m: MessageRow, names: Map<string, string>, maskNames?: (string | null | undefined)[]): ThreadMessage {
  return {
    id: m.id,
    role: m.role as ThreadMessage["role"],
    body: maskNames ? maskText(m.body, maskNames) : m.body,
    createdAt: m.created_at,
    cursor: cursorOf(m),
    authorName: m.author_user_id ? (names.get(m.author_user_id) ?? "Team") : null,
    possibleHealthData: Boolean((m.meta as Record<string, unknown> | null)?.possible_health_data),
    campaign: isCampaign(m.meta),
  };
}

async function staffNames(ctx: StaffContext) {
  const { data } = await ctx.db.from("staff_memberships").select("user_id, display_name").eq("business_id", ctx.businessId);
  const names = new Map((data ?? []).map((s) => [s.user_id, s.display_name]));
  names.set(ctx.userId, ctx.displayName);
  return names;
}

/** Ältere Nachrichten vor einem Cursor (Keyset), älteste zuerst zurückgegeben. */
export async function loadOlderMessages(ctx: StaffContext, conversationId: string, cursor: string) {
  const before = decodeCursor(cursor);
  if (!before) return { messages: [] as ThreadMessage[], olderCursor: null };
  const [{ data }, names] = await Promise.all([
    ctx.db.rpc("messages_page", { p_conversation_id: conversationId, p_before_created_at: before.at, p_before_id: before.id, p_limit: MESSAGE_PAGE + 1 }),
    staffNames(ctx),
  ]);
  const rows = (data ?? []).filter((m) => m.business_id === ctx.businessId);
  let maskNames: (string | null | undefined)[] | undefined;
  if (await presentationMode()) {
    const { data: conv } = await ctx.db.from("conversations").select("contacts(display_name)").eq("business_id", ctx.businessId).eq("id", conversationId).maybeSingle();
    maskNames = [conv?.contacts?.display_name];
  }
  return {
    messages: rows.slice(0, MESSAGE_PAGE).reverse().map((m) => toThreadMessage(m, names, maskNames)),
    olderCursor: rows.length > MESSAGE_PAGE ? cursorOf(rows[MESSAGE_PAGE - 1]) : null,
  };
}

/** Neue Nachrichten nach einem Cursor (Live-Updates), älteste zuerst. */
export async function loadNewerMessages(ctx: StaffContext, conversationId: string, cursor: string) {
  const after = decodeCursor(cursor);
  if (!after) return [] as ThreadMessage[];
  const [{ data }, names] = await Promise.all([
    ctx.db.rpc("messages_after", { p_conversation_id: conversationId, p_after_created_at: after.at, p_after_id: after.id, p_limit: 100 }),
    staffNames(ctx),
  ]);
  return (data ?? []).filter((m) => m.business_id === ctx.businessId).map((m) => toThreadMessage(m, names));
}

export type ConversationDetail = NonNullable<Awaited<ReturnType<typeof getConversationDetail>>>;
