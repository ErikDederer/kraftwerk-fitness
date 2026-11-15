import { scoped, type BusinessScope } from "@/server/business-scope";
import "server-only";
import type Stripe from "stripe";
import { addDaysYmd, berlinToUtc, berlinYmd, type Ymd } from "@/lib/time";
import type { Db } from "@/server/supabase/clients";

/**
 * Verbrauchsabrechnung über Budget: Für Betriebe mit der Regel „nach Verbrauch“ wird der Mehrverbrauch des
 * abgeschlossenen Monats als Rechnungsposition am Stripe-Kunden angelegt; Stripe nimmt sie in die nächste
 * Abo-Rechnung auf. Höchstens eine Position je Betrieb und Monat (Eindeutigkeit in `overage_charges`,
 * zusätzlich Idempotenzschlüssel und Abgleich über Metadaten bei Stripe).
 *
 * Bewusst einfach: eine Position je Monat. Für feinere Verbrauchspreise empfiehlt Stripe Metronome neben dem
 * bestehenden Abo – siehe HANDOFF.md (Entscheidung Verbrauchsabrechnung).
 */

export type OverageOutcome = "none" | "invoiced" | "already" | "skipped" | "failed";

/** Der zuletzt abgeschlossene Monat in Europe/Berlin: Kennung „YYYY-MM“ und Grenzen [from, to). */
export function previousPeriod(now: Date): { period: string; from: Date; to: Date; label: string } {
  const today = berlinYmd(now);
  const thisMonthStart = `${today.slice(0, 7)}-01` as Ymd;
  const lastDayPrev = addDaysYmd(thisMonthStart, -1);
  const prevStart = `${lastDayPrev.slice(0, 7)}-01` as Ymd;
  const label = new Intl.DateTimeFormat("de-DE", { month: "long", year: "numeric", timeZone: "Europe/Berlin" }).format(berlinToUtc(prevStart, "12:00"));
  return { period: prevStart.slice(0, 7), from: berlinToUtc(prevStart, "00:00"), to: berlinToUtc(thisMonthStart, "00:00"), label };
}

export const overageKey = (businessId: string, period: string) => `overage:${businessId}:${period}`;

export async function billOverage(db: Db, stripe: Stripe, businessId: string, now: Date): Promise<OverageOutcome> {
  const { period, from, to, label } = previousPeriod(now);
  const { data: sub } = await db
    .from("business_subscriptions")
    .select("status, overage_policy, stripe_subscription_id, plans(included_budget_cents), billing_accounts(stripe_customer_id), businesses(name)")
    .eq("business_id", businessId)
    .maybeSingle();
  const customer = sub?.billing_accounts?.stripe_customer_id;
  // Nur mit gewählter Regel „nach Verbrauch“, laufendem Abo und Stripe-Kunde
  if (!sub || sub.overage_policy !== "pay_as_you_go" || !customer || !sub.stripe_subscription_id || sub.status === "canceled") return "skipped";

  const { data: existing } = await db.from("overage_charges").select("id, status, amount_cents").eq("business_id", businessId).eq("period", period).maybeSingle();
  if (existing?.status === "invoiced") return "already";

  let row = existing;
  if (!row) {
    const { data: cost, error } = await db.rpc("usage_cost_between", { p_business_id: businessId, p_from: from.toISOString(), p_to: to.toISOString() });
    if (error) return "failed";
    const spentCents = Math.round(Number(cost ?? 0) * 100);
    const includedCents = sub.plans?.included_budget_cents ?? 0;
    const amountCents = spentCents - includedCents;
    if (amountCents <= 0) return "none";
    // Eindeutig je Betrieb und Monat: ein paralleler Lauf verliert hier und liest die vorhandene Zeile
    const inserted = await db
      .from("overage_charges")
      .upsert({ business_id: businessId, period, spent_cents: spentCents, included_cents: includedCents, amount_cents: amountCents }, { onConflict: "business_id,period", ignoreDuplicates: true })
      .select("id, status, amount_cents");
    row = inserted.data?.[0] ?? (await db.from("overage_charges").select("id, status, amount_cents").eq("business_id", businessId).eq("period", period).single()).data;
    if (!row) return "failed";
    if (row.status === "invoiced") return "already";
  }

  const key = overageKey(businessId, period);
  try {
    // Wurde die Position schon angelegt, aber die Antwort ging verloren? → über Metadaten wiederfinden
    const pending = await stripe.invoiceItems.list({ customer, pending: true, limit: 100 });
    const found = pending.data.find((i) => i.metadata?.tresen_overage === key);
    const item =
      found ??
      (await stripe.invoiceItems.create(
        {
          customer,
          subscription: sub.stripe_subscription_id,
          amount: row.amount_cents,
          currency: "eur",
          description: `Mehrverbrauch ${label} (über dem inklusiven Nutzungsbudget) – ${sub.businesses?.name ?? "Betrieb"}`,
          metadata: { tresen_overage: key, business_id: businessId, period },
        },
        { idempotencyKey: key },
      ));
    await db.from("overage_charges").update({ status: "invoiced", stripe_invoice_item_id: item.id, last_error: null }).eq("id", row.id);
    await db.from("audit_events").insert({ business_id: businessId, actor_type: "system", action: "billing.overage_invoiced", details: { period, amount_cents: row.amount_cents } });
    return "invoiced";
  } catch {
    // Kein Inhalt der Stripe-Antwort ins Protokoll; der nächste Lauf versucht es erneut
    await db.from("overage_charges").update({ status: "failed", last_error: "Stripe hat die Position nicht angenommen. Wir versuchen es automatisch erneut." }).eq("id", row.id);
    return "failed";
  }
}

/** Alle Betriebe mit Regel „nach Verbrauch“ für den abgeschlossenen Monat abrechnen. */
export async function billAllOverages(db: Db, stripe: Stripe, now: Date, scope?: BusinessScope | null) {
  const { data } = await scoped(db.from("business_subscriptions").select("business_id").eq("overage_policy", "pay_as_you_go").neq("status", "canceled").not("stripe_subscription_id", "is", null), scope).limit(1000);
  const counts: Record<OverageOutcome, number> = { none: 0, invoiced: 0, already: 0, skipped: 0, failed: 0 };
  for (const s of data ?? []) counts[await billOverage(db, stripe, s.business_id, now)] += 1;
  return counts;
}
