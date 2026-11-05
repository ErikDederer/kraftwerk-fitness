import { randomUUID } from "node:crypto";
import type Stripe from "stripe";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { handleStripeEvent } from "@/server/billing/stripe";
import { connectWebChat, disconnectChannel, getChannelState, markChannelConnected, simulateChannel } from "@/server/chatwoot/channels";
import { provisionChatwoot } from "@/server/chatwoot/platform";
import { chainPosition, createStudioForUser } from "@/server/onboarding/studio";
import { serviceDb, TEST_PASSWORD, userDb } from "../support/db";
import { testConfig } from "../support/engine";

const email = `onboarding-${randomUUID().slice(0, 8)}@test.invalid`;
let userId: string;
const studios: string[] = [];

beforeAll(async () => {
  const { data, error } = await serviceDb().auth.admin.createUser({ email, password: TEST_PASSWORD, email_confirm: true });
  if (error) throw error;
  userId = data.user.id;
});

afterAll(async () => {
  const db = serviceDb();
  if (studios.length) await db.from("studios").delete().in("id", studios);
  await db.from("billing_accounts").delete().eq("owner_user_id", userId);
  await db.auth.admin.deleteUser(userId);
});

function event(type: string, object: Record<string, unknown>): Stripe.Event {
  return { id: `evt_${randomUUID()}`, type, data: { object } } as unknown as Stripe.Event;
}

describe("Studio anlegen (Self-Service)", () => {
  it("legt Studio, Inhaber·in, Wissensbausteine, Leistungen, Kalender und Probe-Abo an", async () => {
    const r = await createStudioForUser(serviceDb() as never, { userId, displayName: "Test Inhaber", studioName: "Neues Studio Ost", planCode: "pro" });
    expect(r.ok).toBe(true);
    const id = (r as { studioId: string }).studioId;
    studios.push(id);
    const owner = await userDb(email);
    const { data: studio } = await owner.from("studios").select("name, slug").eq("id", id).single();
    expect(studio?.name).toBe("Neues Studio Ost");
    expect(studio?.slug).toMatch(/^neues-studio-ost-[0-9a-f]{6}$/);
    expect((await owner.from("knowledge_items").select("key").eq("studio_id", id)).data).toHaveLength(7);
    expect((await owner.from("services").select("code").eq("studio_id", id)).data).toHaveLength(2);
    expect((await owner.from("trainer_availability").select("weekday").eq("studio_id", id)).data).toHaveLength(5);
    const { data: sub } = await owner.from("studio_subscriptions").select("plan_code, status").eq("studio_id", id).single();
    expect(sub).toEqual({ plan_code: "pro", status: "trialing" });
    expect(await chainPosition(serviceDb() as never, id)).toBe(1);
  });

  it("zweites Studio derselben Person: gleiches Abrechnungskonto, Ketten-Position 2", async () => {
    const r = await createStudioForUser(serviceDb() as never, { userId, displayName: "Test Inhaber", studioName: "Neues Studio West", planCode: "start" });
    const id = (r as { studioId: string }).studioId;
    studios.push(id);
    expect(await chainPosition(serviceDb() as never, id)).toBe(2);
    const { data } = await serviceDb().from("studio_subscriptions").select("billing_account_id").in("studio_id", studios);
    expect(new Set(data?.map((d) => d.billing_account_id)).size).toBe(1);
  });

  it("unbekannter Tarif wird abgelehnt", async () => {
    expect(await createStudioForUser(serviceDb() as never, { userId, displayName: "x", studioName: "Y", planCode: "gold" })).toEqual({ ok: false, error: "Unbekannter Tarif." });
  });
});

describe("Stripe-Ereignisse", () => {
  it("Checkout abgeschlossen → Abo aktiv, Kunde am Abrechnungskonto; Duplikat wird ignoriert", async () => {
    const db = serviceDb() as never;
    const sub = `sub_${randomUUID().slice(0, 12)}`;
    const cus = `cus_${randomUUID().slice(0, 12)}`;
    const e = event("checkout.session.completed", { mode: "subscription", client_reference_id: studios[0], subscription: sub, customer: cus });
    expect(await handleStripeEvent(db, e)).toEqual({ handled: true, studioId: studios[0] });
    expect(await handleStripeEvent(db, e)).toEqual({ handled: false });
    const { data } = await serviceDb().from("studio_subscriptions").select("status, stripe_subscription_id, billing_accounts(stripe_customer_id)").eq("studio_id", studios[0]).single();
    expect(data).toEqual({ status: "active", stripe_subscription_id: sub, billing_accounts: { stripe_customer_id: cus } });

    const failed = event("invoice.payment_failed", { parent: { subscription_details: { subscription: sub } } });
    expect((await handleStripeEvent(db, failed)).handled).toBe(true);
    expect((await serviceDb().from("studio_subscriptions").select("status").eq("studio_id", studios[0]).single()).data?.status).toBe("past_due");

    const updated = event("customer.subscription.updated", { id: sub, status: "active", items: { data: [{ current_period_end: 1_900_000_000, price: { id: "price_unbekannt" } }] } });
    await handleStripeEvent(db, updated);
    const after = (await serviceDb().from("studio_subscriptions").select("status, current_period_end").eq("studio_id", studios[0]).single()).data;
    expect(after?.status).toBe("active");
    expect(after?.current_period_end?.slice(0, 4)).toBe("2030");

    await handleStripeEvent(db, event("customer.subscription.deleted", { id: sub, status: "canceled", items: { data: [] } }));
    expect((await serviceDb().from("studio_subscriptions").select("status").eq("studio_id", studios[0]).single()).data?.status).toBe("canceled");
    const audit = await serviceDb().from("audit_events").select("action").eq("studio_id", studios[0]).like("action", "billing.%");
    expect(audit.data?.map((a) => a.action)).toEqual(expect.arrayContaining(["billing.checkout_completed", "billing.payment_failed", "billing.subscription_changed"]));
  });

  it("fremde/unbekannte Abos werden nicht zugeordnet", async () => {
    expect(await handleStripeEvent(serviceDb() as never, event("customer.subscription.updated", { id: "sub_gibtsnicht", status: "active", items: { data: [] } }))).toEqual({ handled: false });
    expect(await handleStripeEvent(serviceDb() as never, event("checkout.session.completed", { mode: "subscription", client_reference_id: randomUUID(), subscription: "sub_x" }))).toEqual({ handled: false });
  });

  it("Inhaber·in kann Abo-Status und Stripe-IDs nicht selbst setzen", async () => {
    const owner = await userDb(email);
    const { error } = await owner.from("studio_subscriptions").update({ status: "active" }).eq("studio_id", studios[1]);
    expect(error).not.toBeNull();
  });
});

describe("Team-Inbox einrichten", () => {
  it("Demo: Verknüpfung ohne externe Aufrufe", async () => {
    const r = await provisionChatwoot(serviceDb() as never, testConfig(), { id: studios[1], name: "West" }, { email, name: "x" });
    expect(r).toMatchObject({ ok: true, mode: "demo", ownerInvited: false });
    expect(await provisionChatwoot(serviceDb() as never, testConfig(), { id: studios[1], name: "West" }, { email, name: "x" })).toEqual({ ok: false, error: "Die Team-Inbox ist bereits verbunden." });
  });

  it("Connected: Account, Admin, Agent Bot, Einrichtungs-Nutzer und Team „Empfang“; Tokens verschlüsselt", async () => {
    const calls: { path: string; body: Record<string, unknown> }[] = [];
    let users = 0;
    const fake = (async (url: string, init: RequestInit) => {
      const path = new URL(url).pathname.replace("/platform/api/v1", "");
      calls.push({ path, body: JSON.parse(String(init.body)) });
      const responses: Record<string, unknown> = {
        "/accounts": { id: 912345 },
        "/users": path === "/users" && ++users === 1 ? { id: 77 } : { id: 78, access_token: "setup-token-geheim" },
        "/accounts/912345/account_users": {},
        "/agent_bots": { id: 5, access_token: "bot-token-geheim" },
        "/api/v1/accounts/912345/teams": { id: 9 },
        "/api/v1/accounts/912345/teams/9/team_members": [],
      };
      return new Response(JSON.stringify(responses[path] ?? {}), { status: path in responses ? 200 : 404 });
    }) as unknown as typeof fetch;
    const config = {
      ...testConfig(),
      mode: "connected" as const,
      isDemo: false,
      encryptionKey: Buffer.alloc(32, 9).toString("base64"),
      chatwoot: { baseUrl: "http://chatwoot.test", publicUrl: "https://inbox.example", platformToken: "platform-token-x" },
    };
    const r = await provisionChatwoot(serviceDb() as never, config, { id: studios[0], name: "Ost" }, { email, name: "Test Inhaber" }, { fetch: fake });
    expect(r).toEqual({ ok: true, mode: "chatwoot", accountId: 912345, inboxUrl: "https://inbox.example/app/accounts/912345/settings/inboxes/new", ownerInvited: true });
    expect(calls.map((c) => c.path)).toEqual([
      "/accounts",
      "/users",
      "/accounts/912345/account_users",
      "/agent_bots",
      "/users",
      "/accounts/912345/account_users",
      "/api/v1/accounts/912345/teams",
      "/api/v1/accounts/912345/teams/9/team_members",
    ]);
    expect(String(calls[3].body.outgoing_url)).toMatch(/^http:\/\/localhost:3000\/api\/channels\/chatwoot\/[A-Za-z0-9_-]{43}$/);
    expect(String(calls[4].body.email)).toMatch(/^einrichtung-a912345-[0-9a-f]{8}@tresen\.invalid$/);
    expect(calls[7].body).toEqual({ user_ids: [77] });
    const { data } = await serviceDb().from("chatwoot_links").select("account_id, agent_bot_id, bot_token_ciphertext, api_token_ciphertext, handoff_team_id").eq("studio_id", studios[0]).single();
    expect(data?.account_id).toBe(912345);
    expect(data?.handoff_team_id).toBe(9);
    expect(data?.bot_token_ciphertext).toMatch(/^v1:/);
    expect(data?.bot_token_ciphertext).not.toContain("bot-token-geheim");
    expect(data?.api_token_ciphertext).toMatch(/^v1:/);
    expect(data?.api_token_ciphertext).not.toContain("setup-token-geheim");

    // Kanäle: Abgleich mit der Inbox weist der Assistenz alle Inboxen zu und liest den Website-Code
    const sync: string[] = [];
    const inboxFetch = (async (url: string, init: RequestInit) => {
      const path = new URL(url).pathname;
      sync.push(`${init.method} ${path}`);
      expect((init.headers as Record<string, string>).api_access_token).toBe("setup-token-geheim");
      if (path.endsWith("/inboxes") && init.method === "GET") {
        return Response.json({ payload: [
          { id: 1, channel_type: "Channel::Whatsapp", name: "WhatsApp", phone_number: "+493023125111" },
          { id: 2, channel_type: "Channel::WebWidget", name: "Website-Chat", website_token: "webTOKEN12345", website_url: "https://studio-ost.example/" },
          { id: 3, channel_type: "Channel::Email" },
        ] });
      }
      return Response.json({});
    }) as unknown as typeof fetch;
    const state = await getChannelState(serviceDb() as never, config, studios[0], { fetch: inboxFetch });
    expect(state).toMatchObject({ linked: true, connected: ["whatsapp", "web"], webWidgetToken: "webTOKEN12345", webLive: false, canAutomate: true });
    expect(state.accounts).toEqual({ whatsapp: { label: "+493023125111", inboxId: 1 }, web: { label: "studio-ost.example", inboxId: 2 } });
    expect(sync).toEqual([
      "GET /api/v1/accounts/912345/inboxes",
      "POST /api/v1/accounts/912345/inboxes/1/set_agent_bot",
      "POST /api/v1/accounts/912345/inboxes/2/set_agent_bot",
    ]);
    // Innerhalb einer Minute kein erneuter Abgleich
    sync.length = 0;
    await getChannelState(serviceDb() as never, config, studios[0], { fetch: inboxFetch });
    expect(sync).toEqual([]);
    // Website-Chat ist schon da → Verbinden liefert den vorhandenen Code ohne neue Inbox
    expect(await connectWebChat(serviceDb() as never, config, { id: studios[0], name: "Ost" }, { fetch: inboxFetch })).toEqual({ ok: true, token: "webTOKEN12345" });
    expect(sync).toEqual([]);
  });

  it("Website-Chat: neue Inbox mit Assistenz; Demo simuliert ohne Inbox", async () => {
    const demoCfg = testConfig();
    expect(await connectWebChat(serviceDb() as never, demoCfg, { id: randomUUID(), name: "X" })).toEqual({ ok: false, error: "Deine Team-Inbox ist noch nicht eingerichtet." });
    const r = await connectWebChat(serviceDb() as never, demoCfg, { id: studios[1], name: "West" });
    expect(r.ok && r.token).toMatch(/^demo[0-9a-f]{24}$/);
    const { data } = await serviceDb().from("chatwoot_links").select("connected_channels").eq("studio_id", studios[1]).single();
    expect(data?.connected_channels).toEqual(["web"]);
    expect(await simulateChannel(serviceDb() as never, studios[1], "instagram")).toBe(true);
    const again = await serviceDb().from("chatwoot_links").select("connected_channels").eq("studio_id", studios[1]).single();
    expect(again.data?.connected_channels).toEqual(["web", "instagram"]);
  });

  it("Website-Chat gilt erst mit der ersten Nachricht als eingebaut", async () => {
    const demoCfg = testConfig();
    expect((await getChannelState(serviceDb() as never, demoCfg, studios[1])).webLive).toBe(false);
    await markChannelConnected(serviceDb() as never, studios[1], "web");
    const state = await getChannelState(serviceDb() as never, demoCfg, studios[1]);
    expect(state.webLive).toBe(true);
    expect(state.accounts.instagram?.label).toBe("@demostudio.nord");
  });

  it("Trennen: Demo ändert nur den Status, sonst wird die Inbox gelöscht", async () => {
    const demoCfg = testConfig();
    expect(await disconnectChannel(serviceDb() as never, demoCfg, studios[1], "web")).toEqual({ ok: true });
    const { data } = await serviceDb().from("chatwoot_links").select("connected_channels, web_widget_token, web_live_at, channel_accounts").eq("studio_id", studios[1]).single();
    expect(data).toMatchObject({ connected_channels: ["instagram"], web_widget_token: null, web_live_at: null });
    expect(Object.keys(data!.channel_accounts as object)).toEqual(["instagram"]);
    expect(await disconnectChannel(serviceDb() as never, demoCfg, studios[1], "web")).toEqual({ ok: false, error: "Dieser Kanal ist nicht verbunden." });

    const calls: string[] = [];
    const del = (async (url: string, init: RequestInit) => {
      calls.push(`${init.method} ${new URL(url).pathname}`);
      return new Response(null, { status: 200 });
    }) as unknown as typeof fetch;
    const connectedCfg = {
      ...testConfig(),
      mode: "connected" as const,
      isDemo: false,
      encryptionKey: Buffer.alloc(32, 9).toString("base64"),
      chatwoot: { baseUrl: "http://chatwoot.test", publicUrl: "https://inbox.example", platformToken: "platform-token-x" },
    };
    expect(await disconnectChannel(serviceDb() as never, connectedCfg, studios[0], "whatsapp", { fetch: del })).toEqual({ ok: true });
    expect(calls).toEqual(["DELETE /api/v1/accounts/912345/inboxes/1"]);
    const after = await serviceDb().from("chatwoot_links").select("connected_channels").eq("studio_id", studios[0]).single();
    expect(after.data?.connected_channels).toEqual(["web"]);
  });

  it("Konten und Website-Status sind für Inhaber·in lesbar, nicht schreibbar", async () => {
    const owner = await userDb(email);
    const { data, error } = await owner.from("chatwoot_links").select("channel_accounts, web_live_at").eq("studio_id", studios[0]).single();
    expect(error).toBeNull();
    expect(data?.channel_accounts).toBeTruthy();
    const w = await owner.from("chatwoot_links").update({ web_live_at: new Date().toISOString() }).eq("studio_id", studios[0]).select();
    expect(w.error ?? (w.data?.length === 0 ? "none" : null)).not.toBeNull();
  });
});
