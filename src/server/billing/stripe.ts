import "server-only";
import Stripe from "stripe";
import type { AppConfig } from "@/server/config";
import { chainPosition } from "@/server/onboarding/studio";
import type { Db } from "@/server/supabase/clients";

/**
 * Stripe-Abos je Studio (Billing + Checkout, Kundenportal). Ohne STRIPE_SECRET_KEY ist alles deaktiviert.
 * Grundsätze: Ein Produkt/Preis je Tarif (plans.stripe_price_id), keine payment_method_types (dynamische
 * Zahlungsarten), Zustand ausschließlich über Webhooks; Zuordnung über Stripe-IDs (Subscription/Customer).
 */
export const CHECKOUT_INTEGRATION_ID = "tresen_studio_abo_qkvmzrta";

export function getStripe(config: AppConfig): Stripe | null {
  const key = config.stripe?.secretKey;
  if (!key) return null;
  return new Stripe(key, { maxNetworkRetries: 2, timeout: 20_000 });
}

export class BillingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BillingError";
  }
}

export async function createCheckoutSession(db: Db, config: AppConfig, studioId: string, actorEmail: string | null): Promise<string> {
  const stripe = getStripe(config);
  if (!stripe) throw new BillingError("Zahlung ist noch nicht eingerichtet.");
  const { data: sub } = await db
    .from("studio_subscriptions")
    .select("status, stripe_subscription_id, billing_account_id, plans(code, stripe_price_id), billing_accounts(id, stripe_customer_id)")
    .eq("studio_id", studioId)
    .single();
  if (!sub) throw new BillingError("Kein Tarif gewählt.");
  if (sub.stripe_subscription_id && sub.status !== "canceled") throw new BillingError("Für dieses Studio besteht bereits ein Abo.");
  const priceId = sub.plans?.stripe_price_id;
  if (!priceId) throw new BillingError("Für diesen Tarif ist noch kein Stripe-Preis hinterlegt.");

  const position = await chainPosition(db, studioId);
  const coupon = position > 1 ? config.stripe?.chainCouponId : undefined;
  const customer = sub.billing_accounts?.stripe_customer_id ?? undefined;

  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    line_items: [{ price: priceId, quantity: 1 }],
    client_reference_id: studioId,
    ...(customer ? { customer } : { customer_email: actorEmail ?? undefined }),
    ...(coupon ? { discounts: [{ coupon }] } : { allow_promotion_codes: true }),
    subscription_data: { metadata: { studio_id: studioId } },
    automatic_tax: { enabled: Boolean(config.stripe?.automaticTax) },
    ...(config.stripe?.automaticTax ? { tax_id_collection: { enabled: true } } : {}),
    billing_address_collection: "required",
    locale: "de",
    integration_identifier: CHECKOUT_INTEGRATION_ID,
    success_url: `${config.baseUrl}/onboarding?schritt=abo&status=erfolg`,
    cancel_url: `${config.baseUrl}/onboarding?schritt=abo&status=abgebrochen`,
  });
  if (!session.url) throw new BillingError("Checkout konnte nicht gestartet werden.");
  return session.url;
}

export async function createPortalSession(db: Db, config: AppConfig, studioId: string): Promise<string> {
  const stripe = getStripe(config);
  if (!stripe) throw new BillingError("Zahlung ist noch nicht eingerichtet.");
  const { data } = await db.from("studio_subscriptions").select("billing_accounts(stripe_customer_id)").eq("studio_id", studioId).single();
  const customer = data?.billing_accounts?.stripe_customer_id;
  if (!customer) throw new BillingError("Noch kein Kundenkonto bei Stripe.");
  const portal = await stripe.billingPortal.sessions.create({ customer, return_url: `${config.baseUrl}/zurueckholen`, locale: "de" });
  return portal.url;
}

const STATUS_MAP: Record<string, "trialing" | "active" | "past_due" | "canceled"> = {
  trialing: "trialing",
  active: "active",
  past_due: "past_due",
  unpaid: "past_due",
  incomplete: "past_due",
  incomplete_expired: "canceled",
  canceled: "canceled",
  paused: "past_due",
};

export type StripeEventResult = { handled: boolean; studioId?: string };

function subscriptionPeriodEnd(sub: Stripe.Subscription): string | null {
  const end = sub.items?.data?.[0]?.current_period_end;
  return typeof end === "number" ? new Date(end * 1000).toISOString() : null;
}

function idOf(v: string | { id: string } | null | undefined): string | null {
  return typeof v === "string" ? v : (v?.id ?? null);
}

async function auditBilling(db: Db, studioId: string, action: string, details: Record<string, unknown> = {}) {
  await db.from("audit_events").insert({ studio_id: studioId, actor_type: "system", action, details: details as never });
}

/** Verarbeitet ein verifiziertes Stripe-Ereignis (idempotent). */
export async function handleStripeEvent(db: Db, event: Stripe.Event, stripe?: Stripe | null): Promise<StripeEventResult> {
  // Bereits verarbeitet? (Markierung erst nach Erfolg – bei Fehlern wiederholt Stripe die Zustellung)
  const { data: seen } = await db.from("inbound_events").select("id").eq("provider", "stripe").eq("external_id", event.id).maybeSingle();
  if (seen) return { handled: false };
  const result = await processStripeEvent(db, event, stripe);
  await db.from("inbound_events").upsert({ provider: "stripe", external_id: event.id }, { onConflict: "provider,external_id", ignoreDuplicates: true });
  return result;
}

async function processStripeEvent(db: Db, event: Stripe.Event, stripe?: Stripe | null): Promise<StripeEventResult> {

  const studioBySubscription = async (subscriptionId: string | null) => {
    if (!subscriptionId) return null;
    const { data } = await db.from("studio_subscriptions").select("studio_id").eq("stripe_subscription_id", subscriptionId).maybeSingle();
    return data?.studio_id ?? null;
  };

  switch (event.type) {
    case "checkout.session.completed": {
      const s = event.data.object;
      if (s.mode !== "subscription") return { handled: false };
      const studioId = s.client_reference_id;
      const subscriptionId = idOf(s.subscription);
      const customerId = idOf(s.customer);
      if (!studioId || !subscriptionId) return { handled: false };
      const { data: sub } = await db.from("studio_subscriptions").select("billing_account_id").eq("studio_id", studioId).maybeSingle();
      if (!sub) return { handled: false };
      await db.from("studio_subscriptions").update({ stripe_subscription_id: subscriptionId, status: "active" }).eq("studio_id", studioId);
      if (customerId && sub.billing_account_id) {
        await db.from("billing_accounts").update({ stripe_customer_id: customerId }).eq("id", sub.billing_account_id).is("stripe_customer_id", null);
      }
      await auditBilling(db, studioId, "billing.checkout_completed");
      return { handled: true, studioId };
    }
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted": {
      const sub = event.data.object;
      const studioId = await studioBySubscription(sub.id);
      if (!studioId) return { handled: false };
      const status = event.type === "customer.subscription.deleted" ? "canceled" : (STATUS_MAP[sub.status] ?? "past_due");
      const priceId = sub.items?.data?.[0]?.price?.id;
      const { data: plan } = priceId ? await db.from("plans").select("code").eq("stripe_price_id", priceId).maybeSingle() : { data: null };
      await db
        .from("studio_subscriptions")
        .update({ status, current_period_end: subscriptionPeriodEnd(sub), ...(plan ? { plan_code: plan.code } : {}) })
        .eq("studio_id", studioId);
      await auditBilling(db, studioId, "billing.subscription_changed", { status });
      return { handled: true, studioId };
    }
    case "invoice.paid":
    case "invoice.payment_failed": {
      const inv = event.data.object;
      const subscriptionId = idOf(inv.parent?.subscription_details?.subscription ?? null);
      const studioId = await studioBySubscription(subscriptionId);
      if (!studioId) return { handled: false };
      if (event.type === "invoice.payment_failed") {
        await db.from("studio_subscriptions").update({ status: "past_due" }).eq("studio_id", studioId);
      }
      await auditBilling(db, studioId, event.type === "invoice.paid" ? "billing.invoice_paid" : "billing.payment_failed");
      return { handled: true, studioId };
    }
    case "charge.dispute.created":
    case "charge.refunded":
    case "radar.early_fraud_warning.created": {
      // Risikoereignisse: Kunde über den Charge auflösen und im Audit-Log aller Studios des Kontos festhalten
      const obj = event.data.object as { customer?: string | { id: string } | null; charge?: string | { id: string } | null };
      let customerId = idOf(obj.customer ?? null);
      const chargeId = idOf(obj.charge ?? null);
      if (!customerId && chargeId && stripe) {
        const charge = await stripe.charges.retrieve(chargeId);
        customerId = idOf(charge.customer);
      }
      if (!customerId) return { handled: false };
      const { data: account } = await db.from("billing_accounts").select("id").eq("stripe_customer_id", customerId).maybeSingle();
      if (!account) return { handled: false };
      const { data: subs } = await db.from("studio_subscriptions").select("studio_id").eq("billing_account_id", account.id);
      for (const s of subs ?? []) await auditBilling(db, s.studio_id, `billing.risk.${event.type}`);
      return { handled: true };
    }
    default:
      return { handled: false };
  }
}
