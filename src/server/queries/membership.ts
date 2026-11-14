import { maskName } from "@/domain/presentation";
import { presentationMode } from "@/server/presentation";
import "server-only";
import type { MembershipStatus } from "@/domain/labels";
import type { StaffContext } from "@/server/auth/context";

export type MembershipRow = {
  id: string;
  token: string;
  status: MembershipStatus;
  plan: string | null;
  linkSentAt: string | null;
  openedAt: string | null;
  completedAt: string | null;
  contactName: string;
  conversationId: string | null;
  reminder: { status: string; dueAt: string; reason: string | null } | null;
  conversationStatus: string | null;
};

export async function listMemberships(ctx: StaffContext): Promise<MembershipRow[]> {
  const { data, error } = await ctx.db
    .from("membership_flows")
    .select("id, token, status, plan_code, link_sent_at, opened_at, completed_at, contact_id, conversation_id, contacts(display_name), conversations(status)")
    .eq("business_id", ctx.businessId)
    .order("updated_at", { ascending: false })
    .limit(200);
  if (error) throw new Error("Anmeldungen konnten nicht geladen werden");
  const hide = await presentationMode();
  const contactIds = data.map((d) => d.contact_id);
  const { data: reminders } = contactIds.length
    ? await ctx.db.from("scheduled_followups").select("contact_id, status, due_at, status_reason").eq("business_id", ctx.businessId).in("contact_id", contactIds)
    : { data: [] };
  const byContact = new Map((reminders ?? []).map((r) => [r.contact_id, r]));
  return data.map((d) => {
    const r = byContact.get(d.contact_id);
    return {
      id: d.id,
      token: d.token,
      status: d.status as MembershipStatus,
      plan: d.plan_code,
      linkSentAt: d.link_sent_at,
      openedAt: d.opened_at,
      completedAt: d.completed_at,
      contactName: hide ? maskName(d.contacts?.display_name) : (d.contacts?.display_name ?? "—"),
      conversationId: d.conversation_id,
      conversationStatus: d.conversations?.status ?? null,
      reminder: r ? { status: r.status, dueAt: r.due_at, reason: r.status_reason } : null,
    };
  });
}
