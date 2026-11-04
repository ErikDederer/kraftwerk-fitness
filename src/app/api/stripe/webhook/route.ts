import { getStripe, handleStripeEvent } from "@/server/billing/stripe";
import { getConfigResult } from "@/server/config";
import { createServiceClient } from "@/server/supabase/clients";

export const dynamic = "force-dynamic";

/**
 * Stripe-Webhook (Abos). Signaturprüfung mit STRIPE_WEBHOOK_SECRET über den rohen Body.
 * Benötigte Ereignisse: checkout.session.completed, customer.subscription.created|updated|deleted,
 * invoice.paid, invoice.payment_failed, charge.dispute.created, charge.refunded, radar.early_fraud_warning.created.
 */
export async function POST(request: Request) {
  const cfg = getConfigResult();
  if (!cfg.ok) return Response.json({ error: "Nicht konfiguriert" }, { status: 503 });
  const stripe = getStripe(cfg.config);
  const secret = cfg.config.stripe?.webhookSecret;
  if (!stripe || !secret) return Response.json({ error: "Zahlung nicht eingerichtet" }, { status: 503 });

  const raw = await request.text();
  if (raw.length > 512_000) return Response.json({ error: "Zu groß" }, { status: 413 });
  let event;
  try {
    event = await stripe.webhooks.constructEventAsync(raw, request.headers.get("stripe-signature") ?? "", secret);
  } catch {
    return Response.json({ error: "Ungültige Signatur" }, { status: 400 });
  }
  try {
    const result = await handleStripeEvent(createServiceClient(), event, stripe);
    return Response.json({ received: true, handled: result.handled });
  } catch {
    // 500 → Stripe wiederholt die Zustellung
    return Response.json({ error: "Verarbeitung fehlgeschlagen" }, { status: 500 });
  }
}
