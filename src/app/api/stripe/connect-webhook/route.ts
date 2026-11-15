import { handleConnectEvent } from "@/server/billing/deposits";
import { getStripe } from "@/server/billing/stripe";
import { getConfigResult } from "@/server/config";
import { log } from "@/server/log";
import { createServiceClient } from "@/server/supabase/clients";

export const dynamic = "force-dynamic";

/**
 * Stripe-Webhook für Ereignisse auf den verbundenen Konten der Betriebe (Anzahlungen).
 * Eigenes Signatur-Geheimnis (STRIPE_CONNECT_WEBHOOK_SECRET). Benötigte Ereignisse:
 * checkout.session.completed, checkout.session.async_payment_succeeded.
 * Idempotent über die Ereignis-ID; Zuordnung über Sitzung UND Konto.
 */
export async function POST(request: Request) {
  const cfg = getConfigResult();
  if (!cfg.ok) return Response.json({ error: "Nicht konfiguriert" }, { status: 503 });
  const stripe = getStripe(cfg.config);
  const secret = cfg.config.stripe?.connectWebhookSecret;
  if (!stripe || !secret) return Response.json({ error: "Anzahlungen nicht eingerichtet" }, { status: 503 });

  const raw = await request.text();
  if (raw.length > 512_000) return Response.json({ error: "Zu groß" }, { status: 413 });
  let event;
  try {
    event = await stripe.webhooks.constructEventAsync(raw, request.headers.get("stripe-signature") ?? "", secret);
  } catch {
    return Response.json({ error: "Ungültige Signatur" }, { status: 400 });
  }
  const db = createServiceClient();
  const { data: seen } = await db.from("inbound_events").select("id").eq("provider", "stripe_connect").eq("external_id", event.id).maybeSingle();
  if (seen) return Response.json({ received: true, handled: false });
  try {
    const result = await handleConnectEvent(db, event);
    await db.from("inbound_events").upsert({ provider: "stripe_connect", external_id: event.id }, { onConflict: "provider,external_id", ignoreDuplicates: true });
    return Response.json({ received: true, handled: result.handled });
  } catch (e) {
    log.error("payments.connect_webhook_failed", { error: e instanceof Error ? e : new Error("unbekannt") });
    // Stripe stellt erneut zu
    return Response.json({ error: "Verarbeitung fehlgeschlagen" }, { status: 500 });
  }
}
