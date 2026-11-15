import Stripe from "stripe";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDaysYmd, berlinYmd } from "@/lib/time";
import { expireDeposits, handleConnectEvent, mapAccountStatus, refreshPendingAccounts, refreshStripeAccount, startStripeOnboarding } from "@/server/billing/deposits";
import { depositConnectorView } from "@/server/connectors/registry";
import { anonDb, cleanupFixtures, createBusinessFixture, serviceDb, TEST_PASSWORD, userDb, type BusinessFixture } from "../support/db";
import { conversation, messagesOf, send, testConfig } from "../support/engine";
import { fakeFetch, fixture, type Reply } from "../support/fixtures";

/**
 * Aufgabe 63 – Anzahlungen über Stripe Connect (Accounts v2, Direktzahlungen).
 * Vertragstests gegen Beispielantworten im Format der Stripe-API; kein Netz, keine echten Schlüssel.
 */

const ACCOUNT = "acct_1TestDeposit0001";
const SESSION = "cs_test_deposit_b1TestSession0001";
const config = {
  ...testConfig(),
  mode: "connected" as const,
  isDemo: false,
  stripe: { secretKey: "rk_test_nicht_echt", webhookSecret: "whsec_nicht_echt", connectWebhookSecret: "whsec_connect_nicht_echt", automaticTax: false },
};
const db = () => serviceDb() as never;
const today = berlinYmd(new Date());
let a: BusinessFixture;
let b: BusinessFixture;

function stripeWith(routes: Record<string, Reply | Reply[]>) {
  const f = fakeFetch(routes);
  const stripe = new Stripe("rk_test_nicht_echt", { httpClient: Stripe.createFetchHttpClient(f.fetch), maxNetworkRetries: 1 });
  return { stripe, calls: f.calls };
}
const form = (body: string | null) => Object.fromEntries(new URLSearchParams(body ?? ""));

beforeAll(async () => {
  a = await createBusinessFixture("dep-a");
  b = await createBusinessFixture("dep-b");
  const svc = serviceDb();
  await svc
    .from("availability")
    .insert([1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ business_id: a.businessId, resource_id: a.resourceId, weekday, start_time: "08:00", end_time: "20:00" })))
    .throwOnError();
});
afterAll(cleanupFixtures);

describe("Stripe-Konto des Betriebs (Accounts v2)", () => {
  it("legt ein Konto als Händler an (volles Dashboard, Gebühren und Verluste bei Stripe) und liefert den Einrichtungslink", async () => {
    const s = stripeWith({
      "POST /v2/core/accounts": { json: fixture("stripe", "v2-account-created") },
      "POST /v2/core/account_links": { json: fixture("stripe", "v2-account-link") },
    });
    const url = await startStripeOnboarding(db(), s.stripe, config, { businessId: a.businessId, email: "inhaber@salon.example" });
    expect(url).toBe("https://connect.stripe.com/d/setup/s/_TestOnboardingLink");

    const create = s.calls.find((c) => c.url.endsWith("/v2/core/accounts"))!;
    expect(create.headers["idempotency-key"]).toBe(`tresen-account:${a.businessId}`);
    expect(create.headers["stripe-version"]).toBeTruthy();
    const body = JSON.parse(create.body!);
    expect(body).toMatchObject({
      contact_email: "inhaber@salon.example",
      dashboard: "full",
      identity: { country: "de" },
      configuration: { merchant: { capabilities: { card_payments: { requested: true } } } },
      defaults: { currency: "eur", responsibilities: { fees_collector: "stripe", losses_collector: "stripe" } },
    });
    expect(JSON.stringify(body)).not.toMatch(/"type"\s*:\s*"(express|standard|custom)"/);
    const link = JSON.parse(s.calls.find((c) => c.url.endsWith("/v2/core/account_links"))!.body!);
    expect(link).toEqual({
      account: ACCOUNT,
      use_case: {
        type: "account_onboarding",
        account_onboarding: { collection_options: { fields: "currently_due" }, refresh_url: "http://localhost:3000/api/connect/anzahlung/start", return_url: "http://localhost:3000/api/connect/anzahlung/callback" },
      },
    });
    expect((await serviceDb().from("businesses").select("stripe_account_id, stripe_account_status").eq("id", a.businessId).single()).data).toEqual({
      stripe_account_id: ACCOUNT,
      stripe_account_status: "onboarding",
    });

    // zweiter Klick („Einrichtung fortsetzen“): kein zweites Konto, nur ein neuer Link
    const again = stripeWith({ "POST /v2/core/account_links": { json: fixture("stripe", "v2-account-link") } });
    await startStripeOnboarding(db(), again.stripe, config, { businessId: a.businessId, email: null });
    expect(again.calls.map((c) => c.url)).toEqual(["https://api.stripe.com/v2/core/account_links"]);
  });

  it("Zustand aus card_payments: aktiv, ausstehend, eingeschränkt", async () => {
    expect(mapAccountStatus(fixture("stripe", "v2-account-active"))).toBe("active");
    expect(mapAccountStatus(fixture("stripe", "v2-account-pending"))).toBe("onboarding");
    expect(mapAccountStatus(fixture("stripe", "v2-account-created"))).toBe("restricted");
    expect(mapAccountStatus({})).toBe("onboarding");

    const s = stripeWith({ [`GET /v2/core/accounts/${ACCOUNT}`]: { json: fixture("stripe", "v2-account-active") } });
    expect(await refreshStripeAccount(db(), s.stripe, a.businessId)).toBe("active");
    expect(s.calls[0].url).toContain("include");
    expect((await serviceDb().from("businesses").select("stripe_account_status").eq("id", a.businessId).single()).data!.stripe_account_status).toBe("active");
  });

  it("Scheduler fragt nur Konten in Einrichtung nach, höchstens stündlich; Stripe-Fehler halten nichts auf", async () => {
    await serviceDb().from("businesses").update({ stripe_account_id: "acct_1TestDeposit0002", stripe_account_status: "onboarding", stripe_account_checked_at: null }).eq("id", b.businessId).throwOnError();
    const down = stripeWith({ "GET /v2/core/accounts/acct_1TestDeposit0002": { status: 500, json: { error: { message: "Stripe kaputt" } } } });
    expect(await refreshPendingAccounts(db(), down.stripe, new Date())).toMatchObject({ failed: 1 });
    const ok = stripeWith({ "GET /v2/core/accounts/acct_1TestDeposit0002": { json: fixture("stripe", "v2-account-pending") } });
    expect(await refreshPendingAccounts(db(), ok.stripe, new Date())).toMatchObject({ checked: 1, active: 0 });
    expect(await refreshPendingAccounts(db(), ok.stripe, new Date())).toMatchObject({ checked: 0 });
    expect(await refreshPendingAccounts(db(), null, new Date())).toEqual({ stripe_not_configured: 1 });
  });

  it("Karte „Verbindungen“: ehrlicher Zustand, in der Demo nicht verbindbar", () => {
    expect(depositConnectorView({ ...testConfig() }, "none").state).toBe("unavailable");
    expect(depositConnectorView(config, "none")).toMatchObject({ state: "not_connected", manageable: true });
    expect(depositConnectorView(config, "onboarding")).toMatchObject({ state: "error", detail: expect.stringMatching(/noch nicht abgeschlossen/) });
    expect(depositConnectorView(config, "active")).toMatchObject({ state: "connected" });
  });
});

describe("Anzahlung bei der Buchung im Chat", () => {
  let conversationId: string;
  let bookingId: string;

  it("Leistung mit Anzahlung: Termin reserviert, Zahlungslink als eigene Nachricht, Direktzahlung auf dem Konto des Betriebs", async () => {
    const svc = serviceDb();
    await svc.from("services").update({ deposit_cents: 2000 }).eq("id", a.serviceId).throwOnError();
    const { data: contact } = await svc.from("contacts").insert({ business_id: a.businessId, display_name: "Dana Zahl", source: "website" }).select("id").single().throwOnError();
    const { data: conv } = await svc.from("conversations").insert({ business_id: a.businessId, contact_id: contact!.id, channel: "web" }).select("id").single().throwOnError();
    conversationId = conv!.id;
    const s = stripeWith({ "POST /v1/checkout/sessions": { json: fixture("stripe", "checkout-session-deposit") } });
    const day = addDaysYmd(today, 4);
    const [y, m, d] = day.split("-");
    const now = new Date();
    await send(a.businessId, conversationId, `Ich möchte ein Probetraining am ${Number(d)}.${Number(m)}.${y} um 10 Uhr buchen`, { config: config as never, stripe: s.stripe, now: () => now });
    await send(a.businessId, conversationId, "1", { config: config as never, stripe: s.stripe, now: () => now });
    await send(a.businessId, conversationId, "Ja", { config: config as never, stripe: s.stripe, now: () => now });

    const msgs = await messagesOf(conversationId);
    const link = msgs.find((x) => (x.meta as { kind?: string } | null)?.kind === "deposit_link")!;
    expect(link.body).toMatch(/Anzahlung von 20,00\s€ bis \d{2}:\d{2} Uhr über diesen sicheren Link \(Stripe\):\nhttps:\/\/checkout\.stripe\.com\//);
    expect(msgs.at(-1)!.body).toMatch(/ist für dich reserviert\. Fest gebucht ist der Termin, sobald die Anzahlung von 20,00\s€ bis \d{2}:\d{2} Uhr eingegangen ist/);
    expect(msgs.at(-1)!.body).not.toMatch(/ist bestätigt/);

    const call = s.calls.find((c) => c.url.endsWith("/v1/checkout/sessions"))!;
    expect(call.headers["stripe-account"]).toBe(ACCOUNT);
    expect(call.headers["idempotency-key"]).toMatch(/^tresen-deposit:/);
    const f = form(call.body);
    expect(f).toMatchObject({
      mode: "payment",
      "line_items[0][price_data][currency]": "eur",
      "line_items[0][price_data][unit_amount]": "2000",
      "line_items[0][price_data][product_data][name]": "Anzahlung: Probetraining",
      locale: "de",
    });
    expect(Object.keys(f).some((k) => k.startsWith("payment_method_types"))).toBe(false);
    expect(Object.keys(f).some((k) => k.includes("application_fee"))).toBe(false);
    const expiresAt = Number(f.expires_at) * 1000;
    expect(expiresAt - now.getTime()).toBeGreaterThanOrEqual(31 * 60_000);
    expect(expiresAt - now.getTime()).toBeLessThanOrEqual(120 * 60_000 + 1000);

    const { data: dep } = await svc.from("booking_deposits").select("booking_id, amount_cents, status, checkout_session_id, stripe_account_id").eq("business_id", a.businessId).single();
    expect(dep).toMatchObject({ amount_cents: 2000, status: "open", checkout_session_id: SESSION, stripe_account_id: ACCOUNT });
    bookingId = dep!.booking_id;
    expect((await svc.from("bookings").select("status").eq("id", bookingId).single()).data!.status).toBe("confirmed");
    expect(f["metadata[booking_id]"]).toBe(bookingId);
  });

  it("Zahlung eingegangen (Webhook des verbundenen Kontos): bezahlt, Nachricht an die Kundin, nur einmal", async () => {
    const event = (type: string, account: string) =>
      ({ id: `evt_${Math.random()}`, type, account, data: { object: { id: SESSION, mode: "payment", payment_status: "paid", payment_intent: "pi_test_1", metadata: { booking_id: bookingId }, client_reference_id: bookingId } } }) as unknown as Stripe.Event;
    // falsches Konto: nichts passiert
    expect(await handleConnectEvent(db(), event("checkout.session.completed", "acct_1Fremd000000"))).toEqual({ handled: false });
    expect((await serviceDb().from("booking_deposits").select("status").eq("booking_id", bookingId).single()).data!.status).toBe("open");

    expect(await handleConnectEvent(db(), event("checkout.session.completed", ACCOUNT))).toEqual({ handled: true });
    expect((await serviceDb().from("booking_deposits").select("status, payment_intent_id").eq("booking_id", bookingId).single()).data).toEqual({ status: "paid", payment_intent_id: "pi_test_1" });
    expect((await messagesOf(conversationId)).at(-1)!.body).toMatch(/^Danke, die Anzahlung ist eingegangen – Probetraining am .* ist jetzt fest gebucht/);
    expect(await handleConnectEvent(db(), event("checkout.session.async_payment_succeeded", ACCOUNT))).toEqual({ handled: false });
    // bezahlt: der Scheduler gibt nichts frei
    expect(await expireDeposits(db(), new Date(Date.now() + 5 * 3_600_000))).toEqual({ expired: 0 });
  });

  it("nicht rechtzeitig bezahlt: Termin freigegeben, Kundin informiert; späte Zahlung → Übergabe ans Team", async () => {
    const svc = serviceDb();
    const { data: contact } = await svc.from("contacts").insert({ business_id: a.businessId, display_name: "Pia Spät", source: "website" }).select("id").single().throwOnError();
    const { data: conv } = await svc.from("conversations").insert({ business_id: a.businessId, contact_id: contact!.id, channel: "web" }).select("id").single().throwOnError();
    const starts = new Date(Date.now() + 6 * 86_400_000);
    starts.setUTCHours(9, 0, 0, 0);
    const { data: booked } = await svc.rpc("book_slot", {
      p_business_id: a.businessId, p_contact_id: contact!.id, p_conversation_id: conv!.id, p_resource_id: a.resourceId, p_service_id: a.serviceId,
      p_starts_at: starts.toISOString(), p_party_size: 1, p_idempotency_key: `dep:${Date.now()}`, p_created_by: "assistant",
    });
    const late = booked![0].booking_id as string;
    await svc.from("booking_deposits").insert({ business_id: a.businessId, booking_id: late, amount_cents: 2000, stripe_account_id: ACCOUNT, checkout_session_id: "cs_test_late_000000001", expires_at: new Date(Date.now() - 10 * 60_000).toISOString() }).throwOnError();

    expect(await expireDeposits(db(), new Date())).toEqual({ expired: 1 });
    expect((await svc.from("bookings").select("status").eq("id", late).single()).data!.status).toBe("cancelled");
    expect((await messagesOf(conv!.id)).at(-1)!.body).toMatch(/nicht rechtzeitig eingegangen, deshalb ist Probetraining am .* wieder freigegeben/);

    const ev = { id: "evt_late", type: "checkout.session.completed", account: ACCOUNT, data: { object: { id: "cs_test_late_000000001", mode: "payment", payment_status: "paid", payment_intent: "pi_late", metadata: { booking_id: late } } } } as unknown as Stripe.Event;
    expect(await handleConnectEvent(db(), ev)).toEqual({ handled: true });
    expect((await svc.from("booking_deposits").select("status").eq("booking_id", late).single()).data!.status).toBe("paid_late");
    const c = await conversation(conv!.id);
    expect(c.status).toBe("team_required");
    expect(c.handoff_reason).toMatch(/Anzahlung nach Ablauf der Frist bezahlt/);
    expect((await messagesOf(conv!.id)).filter((m) => m.role === "assistant").at(-1)!.body).toMatch(/erst nach Ablauf der Frist/);
  });

  it("Absage der Buchung beendet eine offene Anzahlung; Testbuchungen verlangen nie eine Anzahlung", async () => {
    const svc = serviceDb();
    const { data: contact } = await svc.from("contacts").insert({ business_id: a.businessId, display_name: "Ole Absage", source: "website" }).select("id").single().throwOnError();
    const starts = new Date(Date.now() + 8 * 86_400_000);
    starts.setUTCHours(11, 0, 0, 0);
    const { data: booked } = await svc.rpc("book_slot", {
      p_business_id: a.businessId, p_contact_id: contact!.id, p_conversation_id: null as unknown as string, p_resource_id: a.resourceId, p_service_id: a.serviceId,
      p_starts_at: starts.toISOString(), p_party_size: 1, p_idempotency_key: `dep:${Date.now()}:c`, p_created_by: "staff",
    });
    const id = booked![0].booking_id as string;
    await svc.from("booking_deposits").insert({ business_id: a.businessId, booking_id: id, amount_cents: 2000, stripe_account_id: ACCOUNT, checkout_session_id: "cs_test_cancel_00000001", expires_at: new Date(Date.now() + 3_600_000).toISOString() }).throwOnError();
    await svc.rpc("customer_cancel_booking", { p_business_id: a.businessId, p_contact_id: contact!.id, p_booking_id: id });
    expect((await svc.from("booking_deposits").select("status").eq("booking_id", id).single()).data!.status).toBe("cancelled");

    const { createDepositForBooking } = await import("@/server/billing/deposits");
    const { data: tc } = await svc.from("contacts").insert({ business_id: a.businessId, display_name: "Test Person", source: "website", is_test: true }).select("id").single().throwOnError();
    const { data: tb } = await svc.rpc("book_slot", {
      p_business_id: a.businessId, p_contact_id: tc!.id, p_conversation_id: null as unknown as string, p_resource_id: a.resourceId, p_service_id: a.serviceId,
      p_starts_at: new Date(starts.getTime() + 3_600_000).toISOString(), p_party_size: 1, p_idempotency_key: `dep:${Date.now()}:t`, p_created_by: "assistant",
    });
    const none = stripeWith({});
    expect(await createDepositForBooking(db(), none.stripe, config, { businessId: a.businessId, bookingId: tb![0].booking_id, serviceId: a.serviceId, now: new Date(), label: "x" })).toBeNull();
    expect(none.calls).toHaveLength(0);
  });
});

describe("Zugriff", () => {
  it("Anzahlungen nur fürs eigene Team lesbar, nie direkt schreibbar; Funktionen nur für den Server; Konto fremder Betriebe nicht lesbar", async () => {
    const staff = await userDb(a.staffEmail, TEST_PASSWORD);
    const other = await userDb(b.ownerEmail, TEST_PASSWORD);
    expect(((await staff.from("booking_deposits").select("status").eq("business_id", a.businessId)).data ?? []).length).toBeGreaterThanOrEqual(3);
    expect((await other.from("booking_deposits").select("status").eq("business_id", a.businessId)).data).toHaveLength(0);
    expect((await anonDb().from("booking_deposits").select("status")).data ?? []).toHaveLength(0);
    await staff.from("booking_deposits").update({ status: "paid" }).eq("business_id", a.businessId);
    expect((await serviceDb().from("booking_deposits").select("status").eq("checkout_session_id", "cs_test_cancel_00000001").single()).data!.status).toBe("cancelled");
    expect((await staff.rpc("record_deposit_paid", { p_account_id: ACCOUNT, p_session_id: SESSION, p_payment_intent_id: "x", p_paid_at: new Date().toISOString() })).error).not.toBeNull();
    expect((await staff.rpc("expire_booking_deposit", { p_deposit_id: a.businessId, p_now: new Date().toISOString() })).error).not.toBeNull();
    // Die Konto-Kennung ist kein Zugangsschlüssel; fremde Betriebe sehen sie trotzdem nicht (RLS auf businesses)
    expect((await other.from("businesses").select("stripe_account_id").eq("id", a.businessId)).data ?? []).toHaveLength(0);
    expect((await staff.from("businesses").select("stripe_account_status").eq("id", a.businessId).single()).data).toEqual({ stripe_account_status: "active" });
    await staff.from("services").update({ deposit_cents: 1 }).eq("id", a.serviceId);
    expect((await serviceDb().from("services").select("deposit_cents").eq("id", a.serviceId).single()).data!.deposit_cents).toBe(2000);
  });
});
