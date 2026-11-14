import { maskName, maskText } from "@/domain/presentation";
import { presentationMode } from "@/server/presentation";
import "server-only";
import type { MembershipStatus } from "@/domain/labels";
import { addDaysYmd, berlinToUtc, berlinYmd } from "@/lib/time";
import type { StaffContext } from "@/server/auth/context";
import { decodeCursor, encodeCursor } from "@/server/queries/inbox";

/** Filter der Kontaktliste (URL-Parameter `status`, kompatibel mit den früheren Links der Anmeldeliste). */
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

export const CONTACT_PAGE = 50;

/**
 * Eine Liste für alles, was früher unter „Anmeldungen“ und „Datenschutz“ lag – seitenweise per Keyset
 * (created_at, id). Filter und Suche laufen in der Datenbank (Trigramm-Index auf Name und Telefon),
 * Zähler je Filter als indexgestützte count-Abfragen statt über geladene Zeilen.
 * `days`: nur Anmeldungen, die in den letzten n Berliner Kalendertagen abgeschlossen wurden (wie auf „Start“).
 */
export async function listContacts(
  ctx: StaffContext,
  opts: { q?: string; filter: ContactFilter; days?: number; cursor?: string | null; withCounts?: boolean },
  now = new Date(),
) {
  const s = ctx.businessId;
  const since = opts.days ? berlinToUtc(addDaysYmd(berlinYmd(now), -(opts.days - 1)), "00:00").toISOString() : undefined;
  const term = opts.q ? opts.q.replace(/[%_\\]/g, "").trim() : "";
  const needsFlow = opts.filter === "sent" || opts.filter === "unknown" || opts.filter === "completed";

  const build = <Q extends { eq: (c: string, v: string) => Q; is: (c: string, v: null) => Q; gte: (c: string, v: string) => Q; ilike: (c: string, v: string) => Q }>(
    query: Q,
    f: ContactFilter,
  ): Q => {
    let r = query.eq("business_id", s);
    if (term) r = r.ilike("search_text", `%${term.toLowerCase()}%`);
    if (f === "lead" || f === "member") r = r.eq("lifecycle", f).is("anonymized_at", null);
    if (f === "sent" || f === "unknown" || f === "completed") r = r.eq("membership_flows.status", f);
    if (f === "completed" && since) r = r.gte("membership_flows.completed_at", since);
    return r;
  };

  const flowSelect = needsFlow ? "membership_flows!inner(status, completed_at)" : "membership_flows(status, completed_at)";
  let query = build(
    ctx.db.from("contacts").select(`id, display_name, lifecycle, source, created_at, anonymized_at, ${flowSelect}`),
    opts.filter,
  )
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(CONTACT_PAGE + 1);
  const after = decodeCursor(opts.cursor);
  if (after) query = query.or(`created_at.lt."${after.at}",and(created_at.eq."${after.at}",id.lt.${after.id})`);

  // Zähler aller Filter in einer Abfrage (RPC prüft die Zugehörigkeit einmal statt RLS je Zeile)
  const [{ data, error }, countRes] = await Promise.all([
    query,
    opts.withCounts === false
      ? Promise.resolve(null)
      : ctx.db.rpc("contact_counts", { p_business_id: s, p_q: term || undefined, p_completed_since: since }),
  ]);
  if (error) throw new Error("Kontakte konnten nicht geladen werden");
  const hide = await presentationMode();
  const rows = (data ?? []).slice(0, CONTACT_PAGE).map<ContactRow>((c) => {
    const raw = c.membership_flows as unknown;
    const flow = (Array.isArray(raw) ? raw[0] : raw) as { status: string; completed_at: string | null } | null | undefined;
    return {
      id: c.id,
      name: hide ? maskName(c.display_name) : c.display_name,
      lifecycle: c.lifecycle === "member" ? "member" : "lead",
      source: c.source,
      membership: (flow?.status as MembershipStatus | undefined) ?? null,
      completedAt: flow?.completed_at ?? null,
      anonymized: Boolean(c.anonymized_at),
      createdAt: c.created_at,
    };
  });
  const last = rows.at(-1);
  const raw = (countRes?.data ?? null) as Record<string, number> | null;
  const counts = countRes ? (Object.fromEntries(CONTACT_FILTERS.map((f) => [f, Number(raw?.[f] ?? 0)])) as Record<ContactFilter, number>) : null;
  return { rows, counts, nextCursor: (data ?? []).length > CONTACT_PAGE && last ? encodeCursor(last.createdAt, last.id) : null };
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
  const [membership, permissions, followups, bookings, conversation] = await Promise.all([
    ctx.db.from("membership_flows").select("id, token, status, plan_code, link_sent_at, opened_at, completed_at").eq("business_id", s).eq("contact_id", contactId).maybeSingle(),
    ctx.db.from("communication_permissions").select("kind, status, source, updated_at, consent_method, consent_note, consent_at").eq("business_id", s).eq("contact_id", contactId),
    ctx.db.from("scheduled_followups").select("status, status_reason, due_at").eq("business_id", s).eq("contact_id", contactId).order("due_at", { ascending: false }).limit(1),
    ctx.db
      .from("bookings")
      .select("id, starts_at, is_test, resources(name), services(name)")
      .eq("business_id", s)
      .eq("contact_id", contactId)
      .eq("status", "confirmed")
      .gte("ends_at", now.toISOString())
      .order("starts_at")
      .limit(3),
    ctx.db.from("conversations").select("id, status").eq("business_id", s).eq("contact_id", contactId).order("last_message_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const hide = await presentationMode();
  return {
    contact: hide ? { ...contact, display_name: maskName(contact.display_name), phone: contact.phone ? "[Telefon]" : null, notes: maskText(contact.notes, [contact.display_name]) } : contact,
    membership: membership.data,
    permissions: permissions.data ?? [],
    reminder: followups.data?.[0] ?? null,
    bookings: (bookings.data ?? []).map((a) => ({ id: a.id, startsAt: a.starts_at, resource: a.resources?.name ?? "", service: a.services?.name ?? "", isTest: a.is_test })),
    conversation: conversation.data,
  };
}

export type ContactDetail = NonNullable<Awaited<ReturnType<typeof getContactDetail>>>;
