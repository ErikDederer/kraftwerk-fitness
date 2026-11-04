import "server-only";
import { budgetState, periodStartOf, type BudgetState, type OveragePolicy, type PlanRow } from "@/domain/pricing";
import { berlinToUtc, type Ymd } from "@/lib/time";
import type { Db } from "@/server/supabase/clients";

export type StudioBilling = {
  plan: PlanRow | null;
  status: string | null;
  policy: OveragePolicy;
  periodStart: string;
  budget: BudgetState;
};

/** Tarif, Budgetregel und Verbrauch des laufenden Monats (Europe/Berlin). */
export async function getStudioBilling(db: Db, studioId: string, now: Date): Promise<StudioBilling> {
  const periodStart = periodStartOf(now);
  const since = berlinToUtc(periodStart as Ymd, "00:00").toISOString();
  const [{ data: sub }, { data: usage }] = await Promise.all([
    db
      .from("studio_subscriptions")
      .select("status, overage_policy, plans(code, name, monthly_price_cents, included_budget_cents, chain_discount_percent, features)")
      .eq("studio_id", studioId)
      .maybeSingle(),
    db.from("usage_events").select("cost_eur").eq("studio_id", studioId).gte("created_at", since).limit(100_000),
  ]);
  const plan = (sub?.plans as PlanRow | null) ?? null;
  const policy: OveragePolicy = sub?.overage_policy === "pay_as_you_go" ? "pay_as_you_go" : "stop_marketing";
  const spent = (usage ?? []).reduce((a, u) => a + Number(u.cost_eur), 0);
  return {
    plan,
    status: sub?.status ?? null,
    policy,
    periodStart,
    budget: budgetState(Math.round(spent * 100) / 100, (plan?.included_budget_cents ?? 0) / 100, policy),
  };
}

/** Legt fällige Budgetwarnungen (80 %/100 %) einmal je Monat an. Gibt neue Warnungen zurück. */
export async function recordBudgetAlerts(db: Db, studioId: string, billing: StudioBilling): Promise<number> {
  let created = 0;
  for (const threshold of billing.budget.thresholds) {
    const { data } = await db
      .from("budget_alerts")
      .upsert(
        {
          studio_id: studioId,
          period_start: billing.periodStart,
          threshold_percent: threshold,
          spent_eur: billing.budget.spentEur,
          budget_eur: billing.budget.budgetEur,
        },
        { onConflict: "studio_id,period_start,threshold_percent", ignoreDuplicates: true },
      )
      .select("id");
    if (data?.length) {
      created++;
      await db.from("audit_events").insert({
        studio_id: studioId,
        actor_type: "system",
        action: "budget.threshold_reached",
        details: { threshold, policy: billing.policy },
      });
    }
  }
  return created;
}
