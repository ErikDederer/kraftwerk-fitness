import { scoped, type BusinessScope } from "@/server/business-scope";
import { formatWhenIn, isLanguage, type Language } from "@/domain/language";
import "server-only";
import Stripe from "stripe";
import { customerTexts, voiceFromBusiness } from "@/domain/voice";
import { formatBerlin, formatSlotLong } from "@/lib/time";
import type { AppConfig } from "@/server/config";
import { log } from "@/server/log";
import type { Db } from "@/server/supabase/clients";

/**
 * Anzahlungen über Stripe Connect (Aufgabe 63).
 * - Der Betrieb ist Händler: eigenes Stripe-Konto (Accounts v2, „SaaS“-Konfiguration: volles Dashboard,
 *   Gebühren und Verluste bei Stripe), Zahlung als Direktzahlung auf seinem Konto. Tresen nimmt keine Gebühr.
 * - Die Buchung wird sofort reserviert; geht die Anzahlung nicht rechtzeitig ein, gibt der Server sie frei.
 * - Zustand des Kontos: beim Rücksprung aus der Einrichtung, beim Öffnen der Einstellungen und stündlich.
 * Doku: https://docs.stripe.com/connect/saas/tasks/create, …/onboard, …/accept-payment
 */
export type StripeAccountStatus = "none" | "onboarding" | "restricted" | "active";
export const MIN_DEPOSIT_CENTS = 50;

export class DepositError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DepositError";
  }
}

export function eurLabel(cents: number): string {
  return (cents / 100).toLocaleString("de-DE", { style: "currency", currency: "EUR" });
}

/** card_payments-Status des Kontos → Zustand in Tresen. */
export function mapAccountStatus(account: { configuration?: { merchant?: { capabilities?: { card_payments?: { status?: string } } } | null } | null }): StripeAccountStatus {
  const status = account.configuration?.merchant?.capabilities?.card_payments?.status;
  if (status === "active") return "active";
  if (status === "restricted" || status === "rejected" || status === "unsupported") return "restricted";
  return "onboarding";
}

/** Legt das Stripe-Konto des Betriebs an (falls nötig) und liefert den Link zur Einrichtung bei Stripe. */
export async function startStripeOnboarding(
  db: Db,
  stripe: Stripe,
  config: AppConfig,
  input: { businessId: string; email: string | null },
): Promise<string> {
  const { data: business } = await db.from("businesses").select("name, stripe_account_id").eq("id", input.businessId).single();
  if (!business) throw new DepositError("Betrieb nicht gefunden.");
  let accountId = business.stripe_account_id;
  if (!accountId) {
    const account = await stripe.v2.core.accounts.create(
      {
        display_name: business.name.slice(0, 100),
        ...(input.email ? { contact_email: input.email } : {}),
        identity: { country: "de" },
        dashboard: "full",
        configuration: { merchant: { capabilities: { card_payments: { requested: true } } } },
        defaults: { currency: "eur", locales: ["de-DE"], responsibilities: { fees_collector: "stripe", losses_collector: "stripe" } },
        include: ["configuration.merchant"],
      },
      { idempotencyKey: `tresen-account:${input.businessId}` },
    );
    accountId = account.id;
    await db.from("businesses").update({ stripe_account_id: accountId, stripe_account_status: "onboarding", stripe_account_checked_at: new Date().toISOString() }).eq("id", input.businessId);
    await db.from("audit_events").insert({ business_id: input.businessId, actor_type: "system", action: "payments.account_created" });
  }
  const link = await stripe.v2.core.accountLinks.create({
    account: accountId,
    use_case: {
      type: "account_onboarding",
      account_onboarding: {
        collection_options: { fields: "currently_due" },
        refresh_url: `${config.baseUrl}/api/connect/anzahlung/start`,
        return_url: `${config.baseUrl}/api/connect/anzahlung/callback`,
      },
    },
  });
  return link.url;
}

/** Fragt den Zustand des Kontos bei Stripe ab und speichert ihn. */
export async function refreshStripeAccount(db: Db, stripe: Stripe, businessId: string): Promise<StripeAccountStatus> {
  const { data: business } = await db.from("businesses").select("stripe_account_id").eq("id", businessId).single();
  if (!business?.stripe_account_id) return "none";
  const account = await stripe.v2.core.accounts.retrieve(business.stripe_account_id, { include: ["configuration.merchant", "requirements"] });
  const status = mapAccountStatus(account as never);
  await db.from("businesses").update({ stripe_account_status: status, stripe_account_checked_at: new Date().toISOString() }).eq("id", businessId);
  return status;
}

/** Scheduler: Konten in Einrichtung oder mit Einschränkung höchstens stündlich neu abfragen. */
export async function refreshPendingAccounts(db: Db, stripe: Stripe | null, now: Date, scope?: BusinessScope | null): Promise<Record<string, number>> {
  if (!stripe) return { stripe_not_configured: 1 };
  const { data } = await scoped(db.from("businesses").select("id, stripe_account_checked_at").in("stripe_account_status", ["onboarding", "restricted"]), scope, "id").limit(200);
  const total = { checked: 0, active: 0, failed: 0 };
  for (const b of data ?? []) {
    if (b.stripe_account_checked_at && now.getTime() - new Date(b.stripe_account_checked_at).getTime() < 60 * 60_000) continue;
    try {
      total.checked++;
      if ((await refreshStripeAccount(db, stripe, b.id)) === "active") total.active++;
    } catch (e) {
      total.failed++;
      log.warn("payments.account_refresh_failed", { error: e instanceof Error ? e : new Error("unbekannt") });
    }
  }
  return total;
}

export type DepositOffer = { url: string; amount: string; until: string };

/**
 * Anzahlung zu einer frisch reservierten Buchung anlegen: Checkout als Direktzahlung auf dem Konto des Betriebs.
 * Keine Anzahlung (null): Leistung ohne Betrag, Konto nicht bereit, Testbuchung oder Stripe nicht eingerichtet.
 */
export async function createDepositForBooking(
  db: Db,
  stripe: Stripe | null,
  config: AppConfig,
  input: { businessId: string; bookingId: string; serviceId: string; now: Date; label: string },
): Promise<DepositOffer | null> {
  if (!stripe || config.isDemo) return null;
  const [{ data: service }, { data: business }, { data: booking }, { data: existing }] = await Promise.all([
    db.from("services").select("name, deposit_cents").eq("business_id", input.businessId).eq("id", input.serviceId).maybeSingle(),
    db.from("businesses").select("name, stripe_account_id, stripe_account_status, deposit_hold_minutes").eq("id", input.businessId).single(),
    db.from("bookings").select("id, is_test, starts_at, status").eq("business_id", input.businessId).eq("id", input.bookingId).maybeSingle(),
    db.from("booking_deposits").select("status, expires_at, checkout_session_id, amount_cents").eq("booking_id", input.bookingId).maybeSingle(),
  ]);
  const cents = service?.deposit_cents ?? 0;
  if (!booking || booking.is_test || booking.status !== "confirmed" || cents < MIN_DEPOSIT_CENTS) return null;
  if (!business?.stripe_account_id || business.stripe_account_status !== "active") return null;
  if (existing) return null;

  // Frist: eingestellte Haltezeit, höchstens bis kurz vor dem Termin; Stripe verlangt 30 Minuten bis 24 Stunden
  const holdMs = (business.deposit_hold_minutes ?? 120) * 60_000;
  const latest = new Date(booking.starts_at).getTime() - 15 * 60_000;
  const expires = new Date(Math.max(input.now.getTime() + 31 * 60_000, Math.min(input.now.getTime() + holdMs, latest)));
  const session = await stripe.checkout.sessions.create(
    {
      mode: "payment",
      line_items: [
        {
          quantity: 1,
          price_data: { currency: "eur", unit_amount: cents, product_data: { name: `Anzahlung: ${service!.name}`.slice(0, 120), description: input.label.slice(0, 200) } },
        },
      ],
      client_reference_id: input.bookingId,
      metadata: { booking_id: input.bookingId, business_id: input.businessId },
      payment_intent_data: { metadata: { booking_id: input.bookingId, business_id: input.businessId }, description: `Anzahlung ${business.name}`.slice(0, 200) },
      expires_at: Math.floor(expires.getTime() / 1000),
      locale: "de",
      success_url: `${config.baseUrl}/zahlung?status=erfolg`,
      cancel_url: `${config.baseUrl}/zahlung?status=abgebrochen`,
    },
    { stripeAccount: business.stripe_account_id, idempotencyKey: `tresen-deposit:${input.bookingId}` },
  );
  if (!session.url) throw new DepositError("Zahlungslink konnte nicht erstellt werden.");
  const { error } = await db.from("booking_deposits").insert({
    business_id: input.businessId,
    booking_id: input.bookingId,
    amount_cents: cents,
    stripe_account_id: business.stripe_account_id,
    checkout_session_id: session.id,
    expires_at: expires.toISOString(),
  });
  if (error) throw new DepositError("Anzahlung konnte nicht gespeichert werden.");
  await db.from("audit_events").insert({ business_id: input.businessId, actor_type: "system", action: "booking.deposit_requested", entity_type: "booking", entity_id: input.bookingId, details: { amount_cents: cents } });
  return { url: session.url, amount: eurLabel(cents), until: `${formatBerlin(expires, "HH:mm")} Uhr` };
}

/** Texte und Terminangabe in der Sprache des Gesprächs (Leistungsname bleibt, wie der Betrieb ihn pflegt). */
function customerWording(b: { starts_at: string; services: { name: string } | null; businesses: { name: string; assistant_name: string | null; address_form: string | null } | null; conversations: { language: string } | null }) {
  const lang: Language = isLanguage(b.conversations?.language) ? b.conversations.language : "de";
  const when = lang === "de" ? `am ${formatSlotLong(new Date(b.starts_at))}` : formatWhenIn(new Date(b.starts_at), lang);
  return { texts: customerTexts(voiceFromBusiness(b.businesses), lang), what: `${b.services?.name ?? "dein Termin"} ${when}` };
}

async function conversationOf(db: Db, bookingId: string) {
  const { data } = await db
    .from("bookings")
    .select("business_id, contact_id, conversation_id, starts_at, services(name), businesses(name, assistant_name, address_form), conversations(language)")
    .eq("id", bookingId)
    .maybeSingle();
  return data;
}

/**
 * Webhook für Ereignisse auf verbundenen Konten (Connect). Bezahlt → Anzahlung „bezahlt“, Nachricht an die Kundin.
 * Zu spät bezahlt → Hinweis an die Kundin und Übergabe ans Team (Erstattung oder neuer Termin).
 */
export async function handleConnectEvent(db: Db, event: Stripe.Event, now = new Date()): Promise<{ handled: boolean }> {
  if (event.type !== "checkout.session.completed" && event.type !== "checkout.session.async_payment_succeeded") return { handled: false };
  const session = event.data.object;
  if (session.mode !== "payment" || session.payment_status !== "paid" || !event.account) return { handled: false };
  const paymentIntent = typeof session.payment_intent === "string" ? session.payment_intent : (session.payment_intent?.id ?? null);
  const { data: outcome, error } = await db.rpc("record_deposit_paid", {
    p_account_id: event.account,
    p_session_id: session.id,
    p_payment_intent_id: (paymentIntent ?? "") as string,
    p_paid_at: now.toISOString(),
  });
  if (error) throw new Error("Zahlung konnte nicht verbucht werden");
  if (outcome !== "paid" && outcome !== "paid_late") return { handled: false };

  const bookingId = session.metadata?.booking_id ?? session.client_reference_id;
  const b = bookingId ? await conversationOf(db, bookingId) : null;
  if (b?.conversation_id) {
    const { texts, what } = customerWording(b);
    await db.rpc("deliver_proactive_message", {
      p_business_id: b.business_id,
      p_conversation_id: b.conversation_id,
      p_contact_id: b.contact_id,
      p_now: now.toISOString(),
      p_kind: outcome === "paid" ? "deposit_paid" : "deposit_late",
      p_body: outcome === "paid" ? texts.depositPaid(what) : texts.depositLate,
    });
    if (outcome === "paid_late") {
      const { data: conv } = await db.from("conversations").select("ai_epoch, status").eq("id", b.conversation_id).single();
      if (conv?.status === "ai_active") {
        await db.rpc("assistant_handoff", {
          p_business_id: b.business_id,
          p_conversation_id: b.conversation_id,
          p_expected_epoch: conv.ai_epoch,
          p_reason: "Anzahlung nach Ablauf der Frist bezahlt – bitte erstatten oder neuen Termin anbieten",
          // Die Kundin hat den Hinweis schon bekommen – keine zweite Nachricht
          p_customer_text: null as unknown as string,
        });
      }
    }
  }
  return { handled: true };
}

/** Scheduler: offene Anzahlungen nach Ablauf der Frist verfallen lassen und den Termin freigeben. */
export async function expireDeposits(db: Db, now: Date, scope?: BusinessScope | null): Promise<Record<string, number>> {
  // kleine Nachfrist: Stripe meldet eine Zahlung kurz vor Ablauf ggf. erst Sekunden später
  const cutoff = new Date(now.getTime() - 2 * 60_000).toISOString();
  const { data } = await scoped(db.from("booking_deposits").select("id").eq("status", "open").lte("expires_at", cutoff), scope).limit(200);
  const total = { expired: 0 };
  for (const d of data ?? []) {
    const { data: rows, error } = await db.rpc("expire_booking_deposit", { p_deposit_id: d.id, p_now: now.toISOString() });
    if (error) throw new Error("Anzahlung konnte nicht beendet werden");
    const row = rows?.[0];
    if (row?.outcome !== "expired" || !row.booking_id) continue;
    total.expired++;
    const b = await conversationOf(db, row.booking_id);
    if (b?.conversation_id) {
      const { texts, what } = customerWording(b);
      await db.rpc("deliver_proactive_message", {
        p_business_id: b.business_id,
        p_conversation_id: b.conversation_id,
        p_contact_id: b.contact_id,
        p_now: now.toISOString(),
        p_kind: "deposit_expired",
        p_body: texts.depositExpired(what),
      });
    }
  }
  return total;
}
