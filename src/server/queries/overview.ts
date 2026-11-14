import { maskName, maskText } from "@/domain/presentation";
import { presentationMode } from "@/server/presentation";
import "server-only";
import { addDaysYmd, berlinToUtc, berlinYmd } from "@/lib/time";
import { aiResolutionRate, medianResponseSeconds } from "@/domain/kpis";
import { periodStartOf } from "@/domain/pricing";
import type { StaffContext } from "@/server/auth/context";
import { createServiceClient } from "@/server/supabase/clients";

type OverviewCounts = {
  new_conversations_7: number;
  waiting: number;
  team_active: number;
  intro_booked_7: number;
  booked_7: number;
  completed_30: number;
  handoffs_30: number;
  conversations_30: number;
  replies_30: number;
  campaign_sends_30: number;
  month_replies: number;
  month_templates: number;
  month_channels: { channel: string; first: string | null; n: number }[];
  usage_30: Record<string, { n: number; units: number }>;
};

export async function getOverview(ctx: StaffContext, now = new Date()) {
  const today = berlinYmd(now);
  const since7 = berlinToUtc(addDaysYmd(today, -6), "00:00").toISOString();
  const since30 = berlinToUtc(addDaysYmd(today, -29), "00:00").toISOString();
  const s = ctx.businessId;
  // Ersparnis im selben Zeitraum wie das Budget (Kalendermonat, Europe/Berlin)
  const periodStart = periodStartOf(now);
  const sinceMonth = berlinToUtc(periodStart as typeof today, "00:00").toISOString();
  // Alle Zähler in einer indexgestützten Abfrage (RPC overview_counts, RLS über den Nutzer-Client).
  // Erste Rolle und letzte Nachricht je Gespräch sind vorberechnet (Trigger), statt Nachrichten zu laden.
  const [counts, upcoming, events, recentMessages, business] = await Promise.all([
    ctx.db.rpc("overview_counts", {
      p_business_id: s,
      p_since7: since7,
      p_since30: since30,
      p_since_month: sinceMonth,
      p_intro_service: ctx.branch.services[0]?.code ?? undefined,
    }),
    ctx.db
      .from("bookings")
      .select("id, starts_at, conversation_id, contacts(display_name), services(name), resources(name)")
      .eq("business_id", s)
      .eq("status", "confirmed")
      .eq("is_test", false)
      .gte("starts_at", now.toISOString())
      .order("starts_at")
      .limit(5),
    ctx.db
      .from("messages")
      .select("id, body, created_at, conversation_id, conversations(contacts(display_name))")
      .eq("business_id", s)
      .eq("role", "system")
      .order("created_at", { ascending: false })
      .limit(8),
    // Antwortzeit: Median über die letzten 1000 Nachrichten der 30 Tage
    ctx.db
      .from("messages")
      .select("role, created_at, conversation_id")
      .eq("business_id", s)
      .in("role", ["customer", "assistant", "staff"])
      .gte("created_at", since30)
      .order("created_at", { ascending: false })
      .limit(1000),
    ctx.db.from("businesses").select("savings_minutes_per_reply, savings_hourly_rate_eur, savings_comparison_monthly_eur, onboarding_completed_at").eq("id", s).single(),
  ]);
  if (counts.error) throw new Error("Kennzahlen konnten nicht geladen werden");
  const c = counts.data as unknown as OverviewCounts;
  const newConversations = c.new_conversations_7;
  const waiting = c.waiting;
  const teamActive = c.team_active;
  const trialsBooked = c.intro_booked_7;
  const completed = c.completed_30;
  const booked7 = c.booked_7;
  const handoffs30 = c.handoffs_30;
  const conversations30 = c.conversations_30;
  const replies30 = c.replies_30;
  const campaignSends = c.campaign_sends_30;
  const monthReplies = c.month_replies;

  const channelCounts = { whatsappCustomerStarted: 0, whatsappMarketing: 0, freeChannels: 0 };
  for (const row of c.month_channels) {
    if (!row.first) continue;
    if (row.channel === "whatsapp") {
      if (row.first === "customer") channelCounts.whatsappCustomerStarted += row.n;
    } else if (row.channel === "instagram" || row.channel === "facebook" || row.channel === "web") {
      channelCounts.freeChannels += row.n;
    }
  }
  // Marketing-Gespräche zählen über gebuchte Vorlagen (Kampagnen laufen über Chatwoot, nicht über lokale Gespräche)
  channelCounts.whatsappMarketing = Number(c.month_templates);

  const u = (k: string) => c.usage_30[k] ?? { n: 0, units: 0 };
  const usageTotals = {
    modelCalls: u("model_call").n,
    modelTokens: Number(u("model_call").units),
    whatsappOutbound: Number(u("whatsapp_outbound").units),
    whatsappInbound: Number(u("whatsapp_inbound").units),
  };

  const hide = await presentationMode();
  const shown = (n: string | null | undefined, fallback: string) => (hide ? maskName(n) : (n ?? fallback));
  return {
    metrics: { newConversations, waiting, teamActive, trialsBooked, completed, booked7 },
    upcoming: (upcoming.data ?? []).map((a) => ({
      id: a.id,
      startsAt: a.starts_at,
      conversationId: a.conversation_id,
      contact: shown(a.contacts?.display_name, "—"),
      service: a.services?.name ?? "",
      resource: a.resources?.name ?? "",
    })),
    events: (events.data ?? []).map((e) => ({
      id: e.id,
      body: hide ? maskText(e.body, [e.conversations?.contacts?.display_name]) : e.body,
      createdAt: e.created_at,
      conversationId: e.conversation_id,
      contact: e.conversations?.contacts?.display_name ? shown(e.conversations.contacts.display_name, "") : "",
    })),
    usage: usageTotals,
    kpis: {
      conversations30,
      handoffs30,
      aiResolution: aiResolutionRate(conversations30, handoffs30),
      medianResponseSeconds: medianResponseSeconds(
        (recentMessages.data ?? []).map((m) => ({ role: m.role, createdAt: m.created_at, conversationId: m.conversation_id })),
      ),
      replies30,
      campaignSends,
    },
    savingsAssumptions: {
      comparisonMonthlyEur: business.data?.savings_comparison_monthly_eur == null ? null : Number(business.data.savings_comparison_monthly_eur),
      minutesPerReply: Number(business.data?.savings_minutes_per_reply ?? 3),
      hourlyRateEur: Number(business.data?.savings_hourly_rate_eur ?? 18),
    },
    onboardingDone: Boolean(business.data?.onboarding_completed_at),
    month: { periodStart, replies: monthReplies, channels: channelCounts },
  };
}

export type AttentionItem = { id: string; name?: string; title: string; detail: string; href: string; tone: "warn" | "info" };

/**
 * „Braucht deine Aufmerksamkeit“: höchstens `limit` Einträge mit direktem Link, wichtigste zuerst.
 * Reihenfolge: wartende Gespräche (älteste zuerst) → neue Anfragen → unklare Anmeldungen → Zustellfehler.
 */
export async function getAttention(ctx: StaffContext, limit = 5): Promise<AttentionItem[]> {
  const s = ctx.businessId;
  const isLead = ctx.branch.booking_model === "lead";
  const [waiting, unclear, failed, inquiries] = await Promise.all([
    ctx.db
      .from("conversations")
      .select("id, handoff_reason, last_message_at, contacts!inner(display_name)")
      .eq("business_id", s)
      .eq("status", "team_required")
      .order("last_message_at", { ascending: true })
      .limit(limit),
    ctx.db
      .from("membership_flows")
      .select("id, contact_id, contacts!inner(display_name)")
      .eq("business_id", s)
      .eq("status", "unknown")
      .order("updated_at", { ascending: true })
      .limit(limit),
    ctx.db.from("messages").select("id", { count: "exact", head: true }).eq("business_id", s).eq("delivery_status", "failed"),
    isLead
      ? ctx.db
          .from("inquiries")
          .select("id, fields, contacts!inner(display_name)")
          .eq("business_id", s)
          .eq("status", "new")
          .eq("is_test", false)
          .order("created_at", { ascending: true })
          .limit(limit)
      : Promise.resolve({ data: [] as { id: string; fields: unknown; contacts: { display_name: string } }[] }),
  ]);
  const hide = await presentationMode();
  const items: AttentionItem[] = [];
  for (const c of waiting.data ?? []) {
    items.push({
      id: `c-${c.id}`,
      name: hide ? maskName(c.contacts.display_name) : c.contacts.display_name,
      title: "wartet auf eine Antwort",
      detail: (hide ? maskText(c.handoff_reason, [c.contacts.display_name]) : c.handoff_reason) || "Die Assistentin hat an dein Team übergeben.",
      href: `/gespraeche?c=${c.id}`,
      tone: "warn",
    });
  }
  for (const i of inquiries.data ?? []) {
    const f = (i.fields ?? {}) as Record<string, string>;
    items.push({
      id: `i-${i.id}`,
      name: hide ? maskName(f.name || i.contacts.display_name) : f.name || i.contacts.display_name,
      title: "– neue Anfrage",
      detail: (hide ? maskText(f.topic, [f.name, i.contacts.display_name]) : f.topic) || "Im Chat aufgenommen.",
      href: "/termine",
      tone: "warn",
    });
  }
  for (const m of unclear.data ?? []) {
    items.push({
      id: `m-${m.id}`,
      name: hide ? maskName(m.contacts.display_name) : m.contacts.display_name,
      title: "– Anmeldung unklar",
      detail: "Bitte kurz prüfen, ob der Vertrag abgeschlossen wurde.",
      href: `/kontakte?k=${m.contact_id}`,
      tone: "info",
    });
  }
  if ((failed.count ?? 0) > 0) {
    items.push({
      id: "delivery",
      title: `${failed.count} Nachricht${failed.count === 1 ? "" : "en"} nicht zugestellt`,
      detail: "Wir versuchen es automatisch erneut. Prüfe die Kanäle, falls das so bleibt.",
      href: "/einstellungen#kanaele",
      tone: "warn",
    });
  }
  return items.slice(0, limit);
}

export type SetupItem = { id: string; label: string; done: boolean; href: string };

/** Checkliste „Noch offen“ nach dem Onboarding: was zum Start noch fehlt (nur Inhaber·in/Admin). */
export async function getSetupChecklist(ctx: StaffContext, connectedChannels: number): Promise<SetupItem[]> {
  const s = ctx.businessId;
  const [{ data: knowledge }, replies, { data: sub }] = await Promise.all([
    ctx.db.from("knowledge_items").select("key, content").eq("business_id", s).in("key", ["opening_hours", "pricing", "address"]),
    ctx.db.from("messages").select("id", { count: "exact", head: true }).eq("business_id", s).eq("role", "assistant"),
    createServiceClient().from("business_subscriptions").select("status").eq("business_id", s).maybeSingle(),
  ]);
  const essentials = (knowledge ?? []).filter((k) => k.content.trim()).length;
  return [
    { id: "channel", label: "Einen Kanal verbinden", done: connectedChannels > 0, href: "/einstellungen#kanaele" },
    { id: "knowledge", label: "Öffnungszeiten, Preise und Adresse eintragen", done: essentials >= 3, href: "/assistentin" },
    { id: "test", label: "Deine Assistentin im Testchat ausprobieren", done: (replies.count ?? 0) > 0, href: "/assistentin" },
    { id: "plan", label: "Abo abschließen", done: sub?.status === "active", href: "/einstellungen#tarif" },
  ];
}
