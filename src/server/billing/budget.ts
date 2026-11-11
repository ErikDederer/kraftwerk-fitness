import "server-only";
import { budgetState, periodStartOf, summarizeUsage, type BudgetState, type CostBreakdown, type OveragePolicy, type PlanRow } from "@/domain/pricing";
import { berlinToUtc, type Ymd } from "@/lib/time";
import type { Db } from "@/server/supabase/clients";

export type BusinessBilling = {
  plan: PlanRow | null;
  status: string | null;
  policy: OveragePolicy;
  periodStart: string;
  budget: BudgetState;
  breakdown: CostBreakdown;
};

/** Tarif, Budgetregel und Verbrauch des laufenden Monats (Europe/Berlin). */
export async function getBusinessBilling(db: Db, businessId: string, now: Date): Promise<BusinessBilling> {
  const periodStart = periodStartOf(now);
  const since = berlinToUtc(periodStart as Ymd, "00:00").toISOString();
  const [{ data: sub }, { data: usage }] = await Promise.all([
    db
      .from("business_subscriptions")
      .select("status, overage_policy, plans(code, name, monthly_price_cents, included_budget_cents, chain_discount_percent, features)")
      .eq("business_id", businessId)
      .maybeSingle(),
    // Summen je Art in der Datenbank statt bis zu 100.000 Einzelzeilen
    db.rpc("usage_summary", { p_business_id: businessId, p_since: since }),
  ]);
  const plan = (sub?.plans as PlanRow | null) ?? null;
  const policy: OveragePolicy = sub?.overage_policy === "pay_as_you_go" ? "pay_as_you_go" : "stop_marketing";
  const { spentEur, breakdown } = summarizeUsage((usage ?? []).map((u) => ({ kind: u.kind, n: Number(u.n), units: Number(u.units), cost_eur: u.cost_eur })));
  return {
    plan,
    status: sub?.status ?? null,
    policy,
    periodStart,
    budget: budgetState(spentEur, (plan?.included_budget_cents ?? 0) / 100, policy),
    breakdown,
  };
}

/**
 * Legt fällige Budgetwarnungen (80 %/100 %) einmal je Monat an. Gibt die Zahl neuer Warnungen zurück.
 * `onNew` wird für jede NEU angelegte Schwelle genau einmal aufgerufen (z. B. E-Mail an Inhaber·in).
 */
export async function recordBudgetAlerts(db: Db, businessId: string, billing: BusinessBilling, onNew?: (threshold: number) => Promise<unknown>): Promise<number> {
  let created = 0;
  for (const threshold of billing.budget.thresholds) {
    const { data } = await db
      .from("budget_alerts")
      .upsert(
        {
          business_id: businessId,
          period_start: billing.periodStart,
          threshold_percent: threshold,
          spent_eur: billing.budget.spentEur,
          budget_eur: billing.budget.budgetEur,
        },
        { onConflict: "business_id,period_start,threshold_percent", ignoreDuplicates: true },
      )
      .select("id");
    if (data?.length) {
      created++;
      await db.from("audit_events").insert({
        business_id: businessId,
        actor_type: "system",
        action: "budget.threshold_reached",
        details: { threshold, policy: billing.policy },
      });
      // Benachrichtigung darf die Warnung nie verhindern
      await onNew?.(threshold).catch(() => undefined);
    }
  }
  return created;
}
