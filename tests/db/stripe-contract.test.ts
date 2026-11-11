import { randomUUID } from "node:crypto";
import Stripe from "stripe";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { billOverage, overageKey, previousPeriod } from "@/server/billing/overage";
import { createCheckoutSession, createPortalSession } from "@/server/billing/stripe";
import { createBusinessForUser } from "@/server/onboarding/business";
import { anonDb, serviceDb, TEST_PASSWORD, userDb } from "../support/db";
import { testConfig } from "../support/engine";
import { fakeFetch, fixture, type Reply } from "../support/fixtures";

/**
 * Aufgabe 43 – Vertragstests der Stripe-Anbindung gegen Beispielantworten im Format der Stripe-API
 * (tests/fixtures/stripe). Kein Netz, keine echten Schlüssel: Der Stripe-Client bekommt ein Fake-`fetch`.
 */

const email = `stripe-${randomUUID().slice(0, 8)}@test.invalid`;
const staffEmail = `stripe-staff-${randomUUID().slice(0, 8)}@test.invalid`;
let userId: string;
let staffId: string;
let first: string;
let second: string;
const db = () => serviceDb() as never;
const now = new Date("2026-11-03T09:00:00Z");
const { period } = previousPeriod(now);

function stripeWith(routes: Record<string, Reply | Reply[]>) {
  const f = fakeFetch(routes);
  const stripe = new Stripe("rk_test_nicht_echt", { httpClient: Stripe.createFetchHttpClient(f.fetch), maxNetworkRetries: 1 });
  const posts = () => f.calls.filter((c) => c.method === "POST").map((c) => ({ ...c, form: Object.fromEntries(new URLSearchParams(c.body ?? "")) }));
  return { stripe, calls: f.calls, posts };
}
const config = { ...testConfig(), stripe: { secretKey: "rk_test_nicht_echt", webhookSecret: "whsec_nicht_echt", chainCouponId: "kette20", automaticTax: false } };

async function usage(businessId: string, eur: number, at: string) {
  await serviceDb().from("usage_events").insert({ business_id: businessId, kind: "whatsapp_template", units: 1, cost_eur: eur, created_at: at }).throwOnError();
}
const charge = async (businessId: string) => (await serviceDb().from("overage_charges").select("period, spent_cents, included_cents, amount_cents, status, stripe_invoice_item_id").eq("business_id", businessId).maybeSingle()).data;

beforeAll(async () => {
  const svc = serviceDb();
  const u = await svc.auth.admin.createUser({ email, password: TEST_PASSWORD, email_confirm: true });
  const s = await svc.auth.admin.createUser({ email: staffEmail, password: TEST_PASSWORD, email_confirm: true });
  if (u.error || s.error) throw u.error ?? s.error;
  userId = u.data.user.id;
  staffId = s.data.user.id;
  const mk = async (name: string) => ((await createBusinessForUser(db(), { userId, displayName: "Test Inhaber", businessName: name, planCode: "start", branchCode: "friseur" })) as { businessId: string }).businessId;
  first = await mk("Stripe Eins");
  second = await mk("Stripe Zwei");
  await svc.from("staff_memberships").insert({ business_id: first, user_id: staffId, role: "staff", display_name: "Team" }).throwOnError();
  await svc.from("plans").update({ stripe_price_id: "price_test_start" }).eq("code", "start").throwOnError();
});

afterAll(async () => {
  const svc = serviceDb();
  await svc.from("plans").update({ stripe_price_id: null }).eq("code", "start");
  await svc.from("businesses").delete().in("id", [first, second]);
  await svc.from("billing_accounts").delete().eq("owner_user_id", userId);
  await svc.auth.admin.deleteUser(userId);
  await svc.auth.admin.deleteUser(staffId);
});

describe("Checkout und Kundenportal", () => {
  it("erster Betrieb: Abo-Checkout ohne feste Zahlungsarten, Gutscheinfeld erlaubt, Zuordnung über client_reference_id", async () => {
    const s = stripeWith({ "POST /v1/checkout/sessions": { json: fixture("stripe", "checkout-session") } });
    const url = await createCheckoutSession(db(), config, first, email, s.stripe);
    expect(url).toMatch(/^https:\/\/checkout\.stripe\.com\//);
    const form = s.posts()[0].form;
    expect(form).toMatchObject({ mode: "subscription", "line_items[0][price]": "price_test_start", "line_items[0][quantity]": "1", client_reference_id: first, allow_promotion_codes: "true", locale: "de", customer_email: email });
    expect(Object.keys(form).some((k) => k.startsWith("payment_method_types"))).toBe(false);
    expect(Object.keys(form).some((k) => k.startsWith("discounts"))).toBe(false);
    expect(form.integration_identifier).toMatch(/^tresen_/);
    expect(form["automatic_tax[enabled]"]).toBe("false");
    expect(s.calls[0].headers.authorization).toBe("Bearer rk_test_nicht_echt");
  });

  it("zweiter Betrieb derselben Person: Ketten-Coupon wird automatisch angewendet", async () => {
    const s = stripeWith({ "POST /v1/checkout/sessions": { json: fixture("stripe", "checkout-session") } });
    await createCheckoutSession(db(), config, second, email, s.stripe);
    const form = s.posts()[0].form;
    expect(form["discounts[0][coupon]"]).toBe("kette20");
    expect(form).not.toHaveProperty("allow_promotion_codes");
  });

  it("Kundenportal nur mit Stripe-Kunde; Fehler von Stripe werden nicht als Erfolg gewertet", async () => {
    const none = stripeWith({});
    await expect(createPortalSession(db(), config, first, none.stripe)).rejects.toThrow(/Noch kein Kundenkonto/);
    const { data: sub } = await serviceDb().from("business_subscriptions").select("billing_account_id").eq("business_id", first).single();
    await serviceDb().from("billing_accounts").update({ stripe_customer_id: "cus_NeZei8imSbMVvi" }).eq("id", sub!.billing_account_id!).throwOnError();
    const ok = stripeWith({ "POST /v1/billing_portal/sessions": { json: fixture("stripe", "portal-session") } });
    expect(await createPortalSession(db(), config, first, ok.stripe)).toMatch(/^https:\/\/billing\.stripe\.com\//);
    expect(ok.posts()[0].form).toMatchObject({ customer: "cus_NeZei8imSbMVvi", locale: "de" });
    const bad = stripeWith({ "POST /v1/billing_portal/sessions": { status: 400, json: fixture("stripe", "error-invalid-customer") } });
    await expect(createPortalSession(db(), config, first, bad.stripe)).rejects.toThrow();
  });
});

describe("Verbrauchsabrechnung über Budget", () => {
  const item = (id: string, metadata: Record<string, string> = {}) => ({ ...fixture<Record<string, unknown>>("stripe", "invoiceitem"), id, metadata });
  const empty = fixture("stripe", "list-empty");

  beforeAll(async () => {
    await serviceDb().from("business_subscriptions").update({ status: "active", stripe_subscription_id: "sub_test_eins", overage_policy: "pay_as_you_go" }).eq("business_id", first).throwOnError();
    // Oktober: 72,50 € verbraucht (inklusive 60 €) – der laufende November zählt nicht mit
    await usage(first, 50, "2026-10-05T10:00:00Z");
    await usage(first, 22.5, "2026-10-28T10:00:00Z");
    await usage(first, 999, "2026-11-02T10:00:00Z");
    await usage(first, 999, "2026-09-30T10:00:00Z");
  });

  it("abgeschlossener Monat in deutscher Zeit", () => {
    expect(previousPeriod(now)).toMatchObject({ period: "2026-10", label: "Oktober 2026" });
    expect(previousPeriod(now).from.toISOString()).toBe("2026-09-30T22:00:00.000Z");
    expect(previousPeriod(now).to.toISOString()).toBe("2026-10-31T23:00:00.000Z");
    expect(previousPeriod(new Date("2027-01-01T08:00:00Z")).period).toBe("2026-12");
  });

  it("Stripe lehnt ab → „failed“, nichts gilt als berechnet; der nächste Lauf holt es nach", async () => {
    const bad = stripeWith({ "GET /v1/invoiceitems": { json: empty }, "POST /v1/invoiceitems": { status: 400, json: fixture("stripe", "error-invalid-customer") } });
    expect(await billOverage(db(), bad.stripe, first, now)).toBe("failed");
    expect(await charge(first)).toMatchObject({ period, status: "failed", amount_cents: 1250, stripe_invoice_item_id: null });

    const ok = stripeWith({ "GET /v1/invoiceitems": { json: empty }, "POST /v1/invoiceitems": { json: item("ii_test_oktober") } });
    expect(await billOverage(db(), ok.stripe, first, now)).toBe("invoiced");
    const post = ok.posts()[0];
    expect(post.form).toMatchObject({
      customer: "cus_NeZei8imSbMVvi",
      subscription: "sub_test_eins",
      amount: "1250",
      currency: "eur",
      "metadata[tresen_overage]": overageKey(first, period),
      "metadata[period]": "2026-10",
    });
    expect(post.form.description).toMatch(/^Mehrverbrauch Oktober 2026 .* Stripe Eins$/);
    expect(post.headers["idempotency-key"]).toBe(overageKey(first, period));
    expect(await charge(first)).toEqual({ period: "2026-10", spent_cents: 7250, included_cents: 6000, amount_cents: 1250, status: "invoiced", stripe_invoice_item_id: "ii_test_oktober" });
  });

  it("höchstens eine Position je Betrieb und Monat – auch bei wiederholten und parallelen Läufen", async () => {
    const again = stripeWith({});
    expect(await billOverage(db(), again.stripe, first, now)).toBe("already");
    expect(await Promise.all([billOverage(db(), again.stripe, first, now), billOverage(db(), again.stripe, first, now)])).toEqual(["already", "already"]);
    expect(again.calls).toHaveLength(0);
    expect((await serviceDb().from("overage_charges").select("id").eq("business_id", first)).data).toHaveLength(1);
    const { data: audit } = await serviceDb().from("audit_events").select("details").eq("business_id", first).eq("action", "billing.overage_invoiced");
    expect(audit).toEqual([{ details: { period: "2026-10", amount_cents: 1250 } }]);
  });

  it("Antwort ging verloren: vorhandene Position wird über Metadaten wiedergefunden statt doppelt angelegt", async () => {
    await serviceDb().from("business_subscriptions").update({ status: "active", stripe_subscription_id: "sub_test_zwei", overage_policy: "pay_as_you_go" }).eq("business_id", second).throwOnError();
    await usage(second, 80, "2026-10-10T10:00:00Z");
    const lost = stripeWith({ "GET /v1/invoiceitems": { json: { ...(empty as object), data: [item("ii_schon_da", { tresen_overage: overageKey(second, period) })] } } });
    expect(await billOverage(db(), lost.stripe, second, now)).toBe("invoiced");
    expect(lost.posts()).toHaveLength(0);
    expect(await charge(second)).toMatchObject({ status: "invoiced", stripe_invoice_item_id: "ii_schon_da", amount_cents: 2000 });
  });

  it("Rate-Limit: der Lauf gilt als fehlgeschlagen; der nächste holt es mit demselben Idempotenzschlüssel nach", async () => {
    await serviceDb().from("overage_charges").delete().eq("business_id", second).throwOnError();
    const limited = stripeWith({ "GET /v1/invoiceitems": { json: empty }, "POST /v1/invoiceitems": { status: 429, json: fixture("stripe", "error-rate-limit") } });
    expect(await billOverage(db(), limited.stripe, second, now)).toBe("failed");
    expect(await charge(second)).toMatchObject({ status: "failed", stripe_invoice_item_id: null });

    const later = stripeWith({ "GET /v1/invoiceitems": { json: empty }, "POST /v1/invoiceitems": { json: item("ii_nach_429") } });
    expect(await billOverage(db(), later.stripe, second, now)).toBe("invoiced");
    const keys = [...limited.posts(), ...later.posts()].map((p) => p.headers["idempotency-key"]);
    expect(new Set(keys)).toEqual(new Set([overageKey(second, period)]));
    expect(await charge(second)).toMatchObject({ status: "invoiced", stripe_invoice_item_id: "ii_nach_429" });
  });

  it("unter dem Budget → nichts; andere Budgetregel oder kein Abo → übersprungen, ohne Stripe-Aufruf", async () => {
    const quiet = stripeWith({});
    await serviceDb().from("overage_charges").delete().eq("business_id", second).throwOnError();
    await serviceDb().from("usage_events").delete().eq("business_id", second).throwOnError();
    await usage(second, 59.99, "2026-10-10T10:00:00Z");
    expect(await billOverage(db(), quiet.stripe, second, now)).toBe("none");
    expect(await charge(second)).toBeNull();

    await usage(second, 40, "2026-10-11T10:00:00Z");
    await serviceDb().from("business_subscriptions").update({ overage_policy: "stop_marketing" }).eq("business_id", second).throwOnError();
    expect(await billOverage(db(), quiet.stripe, second, now)).toBe("skipped");
    await serviceDb().from("business_subscriptions").update({ overage_policy: "pay_as_you_go", status: "canceled" }).eq("business_id", second).throwOnError();
    expect(await billOverage(db(), quiet.stripe, second, now)).toBe("skipped");
    expect(quiet.calls).toHaveLength(0);
    expect(await charge(second)).toBeNull();
  });

  it("Rechte: Inhaber·in sieht den Mehrverbrauch des eigenen Betriebs; Team und anonym nichts; kein Schreiben über die API", async () => {
    const owner = await userDb(email);
    const staff = await userDb(staffEmail);
    expect((await owner.from("overage_charges").select("period, amount_cents").eq("business_id", first)).data).toEqual([{ period: "2026-10", amount_cents: 1250 }]);
    expect((await staff.from("overage_charges").select("id")).data ?? []).toHaveLength(0);
    expect((await anonDb().from("overage_charges").select("id")).data ?? []).toHaveLength(0);
    expect((await owner.from("overage_charges").insert({ business_id: first, period: "2026-09", spent_cents: 1, included_cents: 0, amount_cents: 1 })).error).not.toBeNull();
    await owner.from("overage_charges").update({ amount_cents: 1 }).eq("business_id", first);
    await owner.from("overage_charges").delete().eq("business_id", first);
    expect((await charge(first))!.amount_cents).toBe(1250);
    expect((await owner.rpc("usage_cost_between", { p_business_id: first, p_from: "2026-10-01T00:00:00Z", p_to: "2026-11-01T00:00:00Z" })).error).not.toBeNull();
  });
});
