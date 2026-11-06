import "server-only";
import type { MembershipStatus } from "@/domain/labels";
import { addDaysYmd, berlinToUtc, berlinYmd } from "@/lib/time";
import type { StaffContext } from "@/server/auth/context";

/** Filter der Kontaktliste (URL-Parameter `status`, kompatibel mit den früheren Mitgliedschafts-Links). */
export const CONTACT_FILTERS = ["all", "lead", "member", "sent", "unknown", "completed"] as const;
export type ContactFilter = (typeof CONTACT_FILTERS)[number];

export function parseContactFilter(v: unknown): ContactFilter {
  return CONTACT_FILTERS.includes(v as ContactFilter) ? (v as ContactFilter) : "all";
}

export type ContactRow = {
  id: string;
  name: string;
  lifecycle: "lead" | "member";
  source: string;
  membership: MembershipStatus | null;
  completedAt: string | null;
  anonymized: boolean;
  createdAt: string;
};

/**
 * Eine Liste für alles, was früher unter „Mitgliedschaften“ und „Datenschutz“ lag.
 * `days`: nur Anmeldungen, die in den letzten n Berliner Kalendertagen abgeschlossen wurden (wie auf „Start“).
 */
export async function listContacts(ctx: StaffContext, opts: { q?: string; filter: ContactFilter; days?: number }, now = new Date()) {
  let query = ctx.db
    .from("contacts")
    .select("id, display_name, lifecycle, source, created_at, anonymized_at, membership_flows(status, completed_at)")
    .eq("business_id", ctx.businessId)
    .order("created_at", { ascending: false })
    .limit(300);
  if (opts.q) query = query.ilike("display_name", `%${opts.q.replace(/[%_\\]/g, "")}%`);
  const { data, error } = await query;
  if (error) throw new Error("Kontakte konnten nicht geladen werden");
  const since = opts.days ? berlinToUtc(addDaysYmd(berlinYmd(now), -(opts.days - 1)), "00:00").getTime() : undefined;

  const all: ContactRow[] = data.map((c) => {
    const raw = c.membership_flows as unknown;
    const flow = (Array.isArray(raw) ? raw[0] : raw) as { status: string; completed_at: string | null } | null | undefined;
    return {
      id: c.id,
      name: c.display_name,
      lifecycle: c.lifecycle === "member" ? "member" : "lead",
      source: c.source,
      membership: (flow?.status as MembershipStatus | undefined) ?? null,
      completedAt: flow?.completed_at ?? null,
      anonymized: Boolean(c.anonymized_at),
      createdAt: c.created_at,
    };
  });
  const matches = (r: ContactRow, f: ContactFilter) => {
    switch (f) {
      case "all":
        return true;
      case "lead":
      case "member":
        return !r.anonymized && r.lifecycle === f;
      case "completed":
        return r.membership === "completed" && (since === undefined || (r.completedAt !== null && new Date(r.completedAt).getTime() >= since));
      default:
        return r.membership === f;
    }
  };
  const counts = Object.fromEntries(CONTACT_FILTERS.map((f) => [f, all.filter((r) => matches(r, f)).length])) as Record<ContactFilter, number>;
  return { rows: all.filter((r) => matches(r, opts.filter)), counts };
}

export async function getContactDetail(ctx: StaffContext, contactId: string, now = new Date()) {
  const s = ctx.businessId;
  const { data: contact } = await ctx.db
    .from("contacts")
    .select("id, display_name, phone, source, lifecycle, notes, created_at, anonymized_at, last_visit_at")
    .eq("business_id", s)
    .eq("id", contactId)
    .maybeSingle();
  if (!contact) return null;
  const [membership, permissions, followups, appointments, conversation] = await Promise.all([
    ctx.db.from("membership_flows").select("id, token, status, plan_code, link_sent_at, opened_at, completed_at").eq("business_id", s).eq("contact_id", contactId).maybeSingle(),
    ctx.db.from("communication_permissions").select("kind, status, source, updated_at, consent_method, consent_note, consent_at").eq("business_id", s).eq("contact_id", contactId),
    ctx.db.from("scheduled_followups").select("status, status_reason, due_at").eq("business_id", s).eq("contact_id", contactId).order("due_at", { ascending: false }).limit(1),
    ctx.db
      .from("appointments")
      .select("id, starts_at, is_test, trainers(name), services(name)")
      .eq("business_id", s)
      .eq("contact_id", contactId)
      .eq("status", "confirmed")
      .gte("ends_at", now.toISOString())
      .order("starts_at")
      .limit(3),
    ctx.db.from("conversations").select("id, status").eq("business_id", s).eq("contact_id", contactId).order("last_message_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  return {
    contact,
    membership: membership.data,
    permissions: permissions.data ?? [],
    reminder: followups.data?.[0] ?? null,
    appointments: (appointments.data ?? []).map((a) => ({ id: a.id, startsAt: a.starts_at, trainer: a.trainers?.name ?? "", service: a.services?.name ?? "", isTest: a.is_test })),
    conversation: conversation.data,
  };
}

export type ContactDetail = NonNullable<Awaited<ReturnType<typeof getContactDetail>>>;
