import "server-only";
import { addDaysYmd, berlinToUtc, berlinYmd } from "@/lib/time";
import { aiResolutionRate, countChannelStarts, medianResponseSeconds } from "@/domain/kpis";
import { periodStartOf } from "@/domain/pricing";
import type { StaffContext } from "@/server/auth/context";
import { createServiceClient } from "@/server/supabase/clients";

export async function getOverview(ctx: StaffContext, now = new Date()) {
  const today = berlinYmd(now);
  const since7 = berlinToUtc(addDaysYmd(today, -6), "00:00").toISOString();
  const since30 = berlinToUtc(addDaysYmd(today, -29), "00:00").toISOString();
  const s = ctx.businessId;
  // Ersparnis im selben Zeitraum wie das Budget (Kalendermonat, Europe/Berlin)
  const periodStart = periodStartOf(now);
  const sinceMonth = berlinToUtc(periodStart as typeof today, "00:00").toISOString();
  const count = async (q: PromiseLike<{ count: number | null }>) => (await q).count ?? 0;

  const [newConversations, waiting, teamActive, trialsBooked, completed, upcoming, events, usage, booked7] = await Promise.all([
    count(ctx.db.from("conversations").select("id", { count: "exact", head: true }).eq("business_id", s).gte("created_at", since7)),
    count(ctx.db.from("conversations").select("id", { count: "exact", head: true }).eq("business_id", s).eq("status", "team_required")),
    count(ctx.db.from("conversations").select("id", { count: "exact", head: true }).eq("business_id", s).eq("status", "team_active")),
    count(
      ctx.db
        .from("appointments")
        .select("id, services!inner(code)", { count: "exact", head: true })
        .eq("business_id", s)
        .eq("status", "confirmed")
        .eq("is_test", false)
        .eq("services.code", "probetraining")
        .gte("created_at", since7),
    ),
    count(ctx.db.from("membership_flows").select("id", { count: "exact", head: true }).eq("business_id", s).eq("status", "completed").gte("completed_at", since30)),
    ctx.db
      .from("appointments")
      .select("id, starts_at, conversation_id, contacts(display_name), services(name), trainers(name)")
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
    ctx.db.from("usage_events").select("kind, units").eq("business_id", s).gte("created_at", since30).limit(10000),
    count(ctx.db.from("appointments").select("id", { count: "exact", head: true }).eq("business_id", s).eq("status", "confirmed").eq("is_test", false).gte("created_at", since7)),
  ]);

  const [handoffs30, conversations30, replies30, recentMessages, campaignSends, business] = await Promise.all([
    count(
      ctx.db
        .from("messages")
        .select("id", { count: "exact", head: true })
        .eq("business_id", s)
        .eq("role", "system")
        .like("body", "An das Team übergeben:%")
        .gte("created_at", since30),
    ),
    count(ctx.db.from("conversations").select("id", { count: "exact", head: true }).eq("business_id", s).gte("created_at", since30)),
    count(ctx.db.from("messages").select("id", { count: "exact", head: true }).eq("business_id", s).eq("role", "assistant").gte("created_at", since30)),
    ctx.db
      .from("messages")
      .select("role, created_at, conversation_id")
      .eq("business_id", s)
      .in("role", ["customer", "assistant", "staff"])
      .gte("created_at", since30)
      .order("created_at", { ascending: false })
      .limit(1000),
    count(ctx.db.from("campaign_recipients").select("id", { count: "exact", head: true }).eq("business_id", s).eq("status", "sent").gte("sent_at", since30)),
    ctx.db.from("businesses").select("savings_minutes_per_reply, savings_hourly_rate_eur, onboarding_completed_at").eq("id", s).single(),
  ]);

  const [monthConversations, monthReplies, monthTemplates] = await Promise.all([
    ctx.db.from("conversations").select("id, channel").eq("business_id", s).gte("created_at", sinceMonth).limit(5000),
    count(ctx.db.from("messages").select("id", { count: "exact", head: true }).eq("business_id", s).eq("role", "assistant").gte("created_at", sinceMonth)),
    ctx.db.from("usage_events").select("units").eq("business_id", s).eq("kind", "whatsapp_template").gte("created_at", sinceMonth).limit(100_000),
  ]);
  const convIds = (monthConversations.data ?? []).map((c) => c.id);
  const firstRole = new Map<string, string>();
  for (let i = 0; i < convIds.length; i += 200) {
    const { data } = await ctx.db
      .from("messages")
      .select("conversation_id, role, created_at")
      .eq("business_id", s)
      .in("conversation_id", convIds.slice(i, i + 200))
      .in("role", ["customer", "assistant", "staff"])
      .order("created_at", { ascending: true })
      .limit(10_000);
    for (const m of data ?? []) if (!firstRole.has(m.conversation_id)) firstRole.set(m.conversation_id, m.role);
  }
  const channelCounts = countChannelStarts(monthConversations.data ?? [], firstRole);
  // Marketing-Gespräche zählen über gebuchte Vorlagen (Kampagnen laufen über Chatwoot, nicht über lokale Gespräche)
  channelCounts.whatsappMarketing = (monthTemplates.data ?? []).reduce((a, u) => a + (u.units ?? 1), 0);

  const usageTotals = { modelCalls: 0, modelTokens: 0, whatsappOutbound: 0, whatsappInbound: 0 };
  for (const u of usage.data ?? []) {
    if (u.kind === "model_call") {
      usageTotals.modelCalls += 1;
      usageTotals.modelTokens += u.units;
    } else if (u.kind === "whatsapp_outbound") usageTotals.whatsappOutbound += u.units;
    else if (u.kind === "whatsapp_inbound") usageTotals.whatsappInbound += u.units;
  }

  return {
    metrics: { newConversations, waiting, teamActive, trialsBooked, completed, booked7 },
    upcoming: (upcoming.data ?? []).map((a) => ({
      id: a.id,
      startsAt: a.starts_at,
      conversationId: a.conversation_id,
      contact: a.contacts?.display_name ?? "—",
      service: a.services?.name ?? "",
      trainer: a.trainers?.name ?? "",
    })),
    events: (events.data ?? []).map((e) => ({
      id: e.id,
      body: e.body,
      createdAt: e.created_at,
      conversationId: e.conversation_id,
      contact: e.conversations?.contacts?.display_name ?? "",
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
 * Reihenfolge: wartende Gespräche (älteste zuerst) → unklare Anmeldungen → Zustellfehler.
 */
export async function getAttention(ctx: StaffContext, limit = 5): Promise<AttentionItem[]> {
  const s = ctx.businessId;
  const [waiting, unclear, failed] = await Promise.all([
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
  ]);
  const items: AttentionItem[] = [];
  for (const c of waiting.data ?? []) {
    items.push({
      id: `c-${c.id}`,
      name: c.contacts.display_name,
      title: "wartet auf eine Antwort",
      detail: c.handoff_reason ?? "Die Assistentin hat an dein Team übergeben.",
      href: `/gespraeche?c=${c.id}`,
      tone: "warn",
    });
  }
  for (const m of unclear.data ?? []) {
    items.push({
      id: `m-${m.id}`,
      name: m.contacts.display_name,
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
