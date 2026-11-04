import "server-only";
import { addDaysYmd, berlinToUtc, berlinYmd } from "@/lib/time";
import { aiResolutionRate, medianResponseSeconds } from "@/domain/kpis";
import type { StaffContext } from "@/server/auth/context";

export async function getOverview(ctx: StaffContext, now = new Date()) {
  const today = berlinYmd(now);
  const since7 = berlinToUtc(addDaysYmd(today, -6), "00:00").toISOString();
  const since30 = berlinToUtc(addDaysYmd(today, -29), "00:00").toISOString();
  const s = ctx.studioId;
  const count = async (q: PromiseLike<{ count: number | null }>) => (await q).count ?? 0;

  const [newConversations, waiting, teamActive, trialsBooked, completed, upcoming, events, usage] = await Promise.all([
    count(ctx.db.from("conversations").select("id", { count: "exact", head: true }).eq("studio_id", s).gte("created_at", since7)),
    count(ctx.db.from("conversations").select("id", { count: "exact", head: true }).eq("studio_id", s).eq("status", "team_required")),
    count(ctx.db.from("conversations").select("id", { count: "exact", head: true }).eq("studio_id", s).eq("status", "team_active")),
    count(
      ctx.db
        .from("appointments")
        .select("id, services!inner(code)", { count: "exact", head: true })
        .eq("studio_id", s)
        .eq("status", "confirmed")
        .eq("services.code", "probetraining")
        .gte("created_at", since7),
    ),
    count(ctx.db.from("membership_flows").select("id", { count: "exact", head: true }).eq("studio_id", s).eq("status", "completed").gte("completed_at", since30)),
    ctx.db
      .from("appointments")
      .select("id, starts_at, conversation_id, contacts(display_name), services(name), trainers(name)")
      .eq("studio_id", s)
      .eq("status", "confirmed")
      .gte("starts_at", now.toISOString())
      .order("starts_at")
      .limit(5),
    ctx.db
      .from("messages")
      .select("id, body, created_at, conversation_id, conversations(contacts(display_name))")
      .eq("studio_id", s)
      .eq("role", "system")
      .order("created_at", { ascending: false })
      .limit(8),
    ctx.db.from("usage_events").select("kind, units").eq("studio_id", s).gte("created_at", since30).limit(10000),
  ]);

  const [handoffs30, conversations30, replies30, recentMessages, campaignSends, studio] = await Promise.all([
    count(
      ctx.db
        .from("messages")
        .select("id", { count: "exact", head: true })
        .eq("studio_id", s)
        .eq("role", "system")
        .like("body", "An das Team übergeben:%")
        .gte("created_at", since30),
    ),
    count(ctx.db.from("conversations").select("id", { count: "exact", head: true }).eq("studio_id", s).gte("created_at", since30)),
    count(ctx.db.from("messages").select("id", { count: "exact", head: true }).eq("studio_id", s).eq("role", "assistant").gte("created_at", since30)),
    ctx.db
      .from("messages")
      .select("role, created_at, conversation_id")
      .eq("studio_id", s)
      .in("role", ["customer", "assistant", "staff"])
      .gte("created_at", since30)
      .order("created_at", { ascending: false })
      .limit(1000),
    count(ctx.db.from("campaign_recipients").select("id", { count: "exact", head: true }).eq("studio_id", s).eq("status", "sent").gte("sent_at", since30)),
    ctx.db.from("studios").select("savings_minutes_per_reply, savings_hourly_rate_eur, onboarding_completed_at").eq("id", s).single(),
  ]);

  const usageTotals = { modelCalls: 0, modelTokens: 0, whatsappOutbound: 0, whatsappInbound: 0 };
  for (const u of usage.data ?? []) {
    if (u.kind === "model_call") {
      usageTotals.modelCalls += 1;
      usageTotals.modelTokens += u.units;
    } else if (u.kind === "whatsapp_outbound") usageTotals.whatsappOutbound += u.units;
    else if (u.kind === "whatsapp_inbound") usageTotals.whatsappInbound += u.units;
  }

  return {
    metrics: { newConversations, waiting, teamActive, trialsBooked, completed },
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
      minutesPerReply: Number(studio.data?.savings_minutes_per_reply ?? 3),
      hourlyRateEur: Number(studio.data?.savings_hourly_rate_eur ?? 18),
    },
    onboardingDone: Boolean(studio.data?.onboarding_completed_at),
  };
}
