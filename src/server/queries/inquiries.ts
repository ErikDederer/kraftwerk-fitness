import { maskName, maskText } from "@/domain/presentation";
import { presentationMode } from "@/server/presentation";
import "server-only";
import { leadSummary, type InquiryStatus } from "@/domain/leads";
import type { StaffContext } from "@/server/auth/context";
import { decodeCursor, encodeCursor } from "./inbox";

export const INQUIRY_PAGE = 30;

export type InquiryItem = {
  id: string;
  createdAt: string;
  status: InquiryStatus;
  isTest: boolean;
  conversationId: string | null;
  contactId: string;
  contactName: string;
  /** Angaben in der Reihenfolge des Branchenpakets */
  lines: { key: string; label: string; value: string }[];
};

/** PostgREST-Filter: Zeitstempel in Anführungszeichen (enthält „+“ und „:“). */
const q = (v: string) => `"${v.replace(/"/g, "")}"`;

/**
 * Anfragen des Betriebs, neueste zuerst (Keyset über created_at, id – kein OFFSET).
 * „open“ = Neu + In Arbeit, „done“ = Erledigt. RLS begrenzt zusätzlich auf den eigenen Betrieb.
 */
export async function listInquiries(
  ctx: StaffContext,
  filter: { view: "open" | "done"; cursor?: string | null },
): Promise<{ items: InquiryItem[]; nextCursor: string | null }> {
  let query = ctx.db
    .from("inquiries")
    .select("id, created_at, status, is_test, conversation_id, contact_id, fields, contacts!inner(display_name)")
    .eq("business_id", ctx.businessId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(INQUIRY_PAGE + 1);
  query = filter.view === "done" ? query.eq("status", "done") : query.in("status", ["new", "in_progress"]);
  const after = decodeCursor(filter.cursor);
  if (after) query = query.or(`created_at.lt.${q(after.at)},and(created_at.eq.${q(after.at)},id.lt.${after.id})`);
  const { data, error } = await query;
  if (error) throw new Error("Anfragen konnten nicht geladen werden");
  const rows = data ?? [];
  const page = rows.slice(0, INQUIRY_PAGE);
  const last = page.at(-1);
  const spec = ctx.branch.lead_fields;
  const hide = await presentationMode();
  return {
    items: page.map((r) => {
      const raw = (r.fields ?? {}) as Record<string, string>;
      // Präsentationsmodus: Name und Kontaktangabe ausblenden, auch wo sie im Freitext vorkommen
      const who = [raw.name, r.contacts.display_name];
      const fields = hide
        ? Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, k === "name" ? maskName(v) : k === "contact" ? "[Kontakt]" : maskText(v, who)]))
        : raw;
      return {
        id: r.id,
        createdAt: r.created_at,
        status: r.status as InquiryStatus,
        isTest: r.is_test,
        conversationId: r.conversation_id,
        contactId: r.contact_id,
        contactName: fields.name || (hide ? maskName(r.contacts.display_name) : r.contacts.display_name),
        lines: leadSummary(fields, spec),
      };
    }),
    nextCursor: rows.length > INQUIRY_PAGE && last ? encodeCursor(last.created_at, last.id) : null,
  };
}

export type InquiryCounts = { open: number; inProgress: number; created7: number };

/** Zähler für Start und Kopfzeile (eine Abfrage, ohne Testanfragen). */
export async function getInquiryCounts(ctx: StaffContext, now = new Date()): Promise<InquiryCounts> {
  const { data } = await ctx.db.rpc("inquiry_counts", { p_business_id: ctx.businessId, p_since7: new Date(now.getTime() - 7 * 86_400_000).toISOString() });
  const c = (data ?? {}) as { open?: number; in_progress?: number; created_7?: number };
  return { open: Number(c.open ?? 0), inProgress: Number(c.in_progress ?? 0), created7: Number(c.created_7 ?? 0) };
}

/** Wie oft die Assistentin in den letzten 7 Tagen den externen Buchungslink verschickt hat. */
export async function getBookingLinksSent7(ctx: StaffContext, now = new Date()): Promise<number> {
  const { count } = await ctx.db
    .from("messages")
    .select("id", { count: "exact", head: true })
    .eq("business_id", ctx.businessId)
    .eq("role", "assistant")
    .eq("meta->>kind", "booking_link")
    .gte("created_at", new Date(now.getTime() - 7 * 86_400_000).toISOString());
  return count ?? 0;
}
