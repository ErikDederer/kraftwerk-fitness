import { createHmac, randomInt } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createChatwootMockClient, type MockCall } from "@/server/chatwoot/client";
import { processChatwootWebhook, type WebhookDeps } from "@/server/chatwoot/webhook";
import { encryptSecret, newToken, parseEncryptionKey } from "@/server/crypto/secretbox";
import { cleanupFixtures, createBusinessFixture, serviceDb, userDb, type BusinessFixture } from "../support/db";
import { messagesOf, testConfig } from "../support/engine";

const KEY_B64 = Buffer.alloc(32, 3).toString("base64");
const config = { ...testConfig(), encryptionKey: KEY_B64 };
const key = parseEncryptionKey(KEY_B64)!;

let a: BusinessFixture;
let b: BusinessFixture;
let tokenA: string;
let tokenB: string;
const accountA = 100_000 + randomInt(1, 800_000);
const accountB = accountA + 1;
const SECRET_B = "webhook-secret-nur-test";
let calls: MockCall[] = [];

function deps(): WebhookDeps {
  return {
    db: serviceDb() as never,
    config,
    clientFactory: () => createChatwootMockClient(calls),
    schedule: () => undefined, // ersetzt pro Aufruf
  };
}

/** Führt den Webhook aus und wartet auf die Hintergrundarbeit (wie after() in der Route). */
async function hook(token: string, body: unknown, headers: { signature?: string; timestamp?: string } = {}) {
  const tasks: Promise<void>[] = [];
  const d = deps();
  d.schedule = (task) => {
    tasks.push(task());
  };
  const res = await processChatwootWebhook(d, {
    token,
    rawBody: JSON.stringify(body),
    signature: headers.signature ?? null,
    timestamp: headers.timestamp ?? null,
  });
  await Promise.all(tasks);
  return res;
}

let msgSeq = randomInt(1, 1_000_000) * 100;
function incoming(conversationId: number, content: string, opts: { accountId?: number; contactId?: number } = {}) {
  return {
    event: "message_created",
    id: ++msgSeq,
    content,
    message_type: "incoming",
    private: false,
    sender: { id: opts.contactId ?? conversationId + 5, name: "Test Kontakt", type: "contact", phone_number: null },
    account: { id: opts.accountId ?? accountA },
    conversation: { id: conversationId, status: "pending", channel: "Channel::Whatsapp" },
  };
}

async function convByChatwoot(businessId: string, chatwootId: number) {
  const { data } = await serviceDb()
    .from("conversations")
    .select("id, status, channel, contact_id")
    .eq("business_id", businessId)
    .eq("chatwoot_conversation_id", chatwootId)
    .single();
  return data!;
}

beforeAll(async () => {
  a = await createBusinessFixture("cw-a");
  b = await createBusinessFixture("cw-b");
  const db = serviceDb();
  const ta = newToken();
  const tb = newToken();
  tokenA = ta.token;
  tokenB = tb.token;
  await db
    .from("chatwoot_links")
    .insert([
      { business_id: a.businessId, account_id: accountA, webhook_token_hash: ta.hash, handoff_team_id: 4, bot_token_ciphertext: encryptSecret("bot-a", key) },
      { business_id: b.businessId, account_id: accountB, webhook_token_hash: tb.hash, webhook_secret_ciphertext: encryptSecret(SECRET_B, key) },
    ])
    .throwOnError();
  await db.from("knowledge_items").insert({ business_id: a.businessId, key: "opening_hours", title: "Öffnungszeiten", content: "Mo–So 7–22 Uhr (Test)" }).throwOnError();
});
afterAll(cleanupFixtures);

describe("Chatwoot-Webhook → Engine → Zustellung", () => {
  it("unbekanntes Token → 404, ohne Hinweis", async () => {
    const res = await hook(newToken().token, incoming(1, "Hallo"));
    expect(res.status).toBe(404);
  });

  it("Kundennachricht: Kontakt + Gespräch angelegt, Antwort über Chatwoot zugestellt", async () => {
    calls = [];
    const cw = 5_000 + randomInt(1, 100_000);
    const res = await hook(tokenA, incoming(cw, "Wann habt ihr geöffnet?"));
    expect(res).toEqual({ status: 200, body: { accepted: "customer_message" } });

    const conv = await convByChatwoot(a.businessId, cw);
    expect(conv.channel).toBe("whatsapp");
    // Die erste Nachricht über einen Kanal markiert ihn auf der Kanal-Karte als verbunden
    const { data: linkRow } = await serviceDb().from("chatwoot_links").select("connected_channels").eq("business_id", a.businessId).single();
    expect(linkRow?.connected_channels).toContain("whatsapp");
    const msgs = await serviceDb()
      .from("messages")
      .select("role, body, delivery_status, external_id")
      .eq("conversation_id", conv.id)
      .order("created_at");
    const reply = msgs.data!.find((m) => m.role === "assistant")!;
    expect(reply.body).toContain("Mo–So 7–22 Uhr (Test)");
    expect(reply.delivery_status).toBe("sent");
    expect(reply.external_id).toMatch(/^\d+$/);
    expect(calls.filter((c) => c.method === "sendMessage" && c.conversationId === cw)).toHaveLength(1);
    expect(msgs.data!.find((m) => m.role === "customer")!.delivery_status).toBe("local");
  });

  it("doppelte Zustellung desselben Webhooks erzeugt keine zweite Antwort", async () => {
    calls = [];
    const cw = 5_000 + randomInt(100_001, 200_000);
    const body = incoming(cw, "Wann habt ihr geöffnet?");
    await hook(tokenA, body);
    await hook(tokenA, body);
    const conv = await convByChatwoot(a.businessId, cw);
    const msgs = await messagesOf(conv.id);
    expect(msgs.filter((m) => m.role === "customer")).toHaveLength(1);
    expect(msgs.filter((m) => m.role === "assistant")).toHaveLength(1);
    expect(calls.filter((c) => c.method === "sendMessage")).toHaveLength(1);
  });

  it("Übergabe: Status open, Label, Team, private Notiz – nach der Kundenantwort", async () => {
    calls = [];
    const cw = 5_000 + randomInt(200_001, 300_000);
    await hook(tokenA, incoming(cw, "Ich möchte mit einem Mitarbeiter sprechen."));
    const conv = await convByChatwoot(a.businessId, cw);
    expect(conv.status).toBe("team_required");
    const mine = calls.filter((c) => c.conversationId === cw).map((c) => c.method);
    expect(mine).toEqual(["sendMessage", "sendMessage", "addLabels", "assignTeam", "toggleStatus"]);
    const note = calls.filter((c) => c.conversationId === cw)[1];
    expect(note.args[1]).toEqual({ private: true });
    expect(calls.find((c) => c.method === "toggleStatus" && c.conversationId === cw)!.args).toEqual(["open"]);
    expect(calls.find((c) => c.method === "assignTeam" && c.conversationId === cw)!.args).toEqual([4]);
    const { data: action } = await serviceDb().from("outbound_actions").select("status").eq("conversation_id", conv.id).single();
    expect(action?.status).toBe("done");

    // Chatwoot meldet „open“ zurück → bleibt „Team erforderlich“ (keine Übernahme durch Echo)
    await hook(tokenA, { event: "conversation_status_changed", id: cw, status: "open" });
    expect((await convByChatwoot(a.businessId, cw)).status).toBe("team_required");
  });

  it("Team antwortet in Chatwoot → Team übernimmt, Assistenz schweigt; pending → zurück an die KI; resolved → abgeschlossen", async () => {
    calls = [];
    const cw = 5_000 + randomInt(300_001, 400_000);
    await hook(tokenA, incoming(cw, "Hallo"));
    const staff = { ...incoming(cw, "Hi, hier ist Sam vom Team"), message_type: "outgoing", sender: { id: 9, name: "Sam", type: "user" } };
    expect((await hook(tokenA, staff)).body).toEqual({ accepted: "staff_message" });
    expect((await convByChatwoot(a.businessId, cw)).status).toBe("team_active");
    await hook(tokenA, staff); // doppelt
    const conv = await convByChatwoot(a.businessId, cw);
    const staffMsgs = (await messagesOf(conv.id)).filter((m) => m.role === "staff");
    expect(staffMsgs).toHaveLength(1);

    const before = calls.length;
    await hook(tokenA, incoming(cw, "Wann habt ihr geöffnet?"));
    expect(calls.length).toBe(before); // keine KI-Antwort

    await hook(tokenA, { event: "conversation_status_changed", id: cw, status: "pending" });
    expect((await convByChatwoot(a.businessId, cw)).status).toBe("ai_active");
    await hook(tokenA, { event: "conversation_status_changed", id: cw, status: "resolved" });
    expect((await convByChatwoot(a.businessId, cw)).status).toBe("closed");
  });

  it("Abmeldung im Chat wird gespeichert und einmal bestätigt", async () => {
    calls = [];
    const cw = 5_000 + randomInt(400_001, 500_000);
    await hook(tokenA, incoming(cw, "Bitte keine weiteren Nachrichten."));
    const conv = await convByChatwoot(a.businessId, cw);
    const { data: perms } = await serviceDb().from("communication_permissions").select("kind, status").eq("contact_id", conv.contact_id);
    expect(perms?.every((p) => p.status === "revoked")).toBe(true);
    expect(calls.filter((c) => c.method === "sendMessage" && c.conversationId === cw)).toHaveLength(1);
  });

  it("fremder Account im Payload → 403, nichts angelegt", async () => {
    const cw = 5_000 + randomInt(500_001, 600_000);
    const res = await hook(tokenA, incoming(cw, "Hallo", { accountId: accountB }));
    expect(res.status).toBe(403);
    const { data } = await serviceDb().from("conversations").select("id").eq("chatwoot_conversation_id", cw);
    expect(data ?? []).toHaveLength(0);
  });

  it("Studio mit Webhook-Secret: nur korrekt signierte Webhooks", async () => {
    const cw = 5_000 + randomInt(600_001, 700_000);
    const body = incoming(cw, "Hallo", { accountId: accountB });
    expect((await hook(tokenB, body)).status).toBe(401);
    const ts = String(Math.floor(Date.now() / 1000));
    const raw = JSON.stringify(body);
    const signature = `sha256=${createHmac("sha256", SECRET_B).update(`${ts}.${raw}`).digest("hex")}`;
    expect((await hook(tokenB, body, { signature, timestamp: ts })).status).toBe(200);
    // Gespräch gehört zu Studio B, nicht zu A
    const { data } = await serviceDb().from("conversations").select("business_id").eq("chatwoot_conversation_id", cw);
    expect(data?.map((r) => r.business_id)).toEqual([b.businessId]);
  });

  it("fehlgeschlagene Zustellung wird markiert und später erneut versucht", async () => {
    const cw = 5_000 + randomInt(700_001, 800_000);
    const failing: WebhookDeps = { ...deps(), clientFactory: () => createChatwootMockClient([], { failWith: new Error("Netzwerk") }) };
    const tasks: Promise<void>[] = [];
    failing.schedule = (t) => void tasks.push(t());
    await processChatwootWebhook(failing, { token: tokenA, rawBody: JSON.stringify(incoming(cw, "Wann habt ihr geöffnet?")), signature: null, timestamp: null });
    await Promise.all(tasks);
    const conv = await convByChatwoot(a.businessId, cw);
    const { data: m } = await serviceDb().from("messages").select("delivery_status, delivery_attempts, delivery_error").eq("conversation_id", conv.id).eq("role", "assistant").single();
    expect(m).toMatchObject({ delivery_status: "failed", delivery_attempts: 1, delivery_error: "Netzwerk" });
  });
});

describe("RLS: chatwoot_links und outbound_actions", () => {
  it("Team-Rolle sieht keine Verknüpfung", async () => {
    const staff = await userDb(a.staffEmail);
    const { data } = await staff.from("chatwoot_links").select("account_id").eq("business_id", a.businessId);
    expect(data ?? []).toHaveLength(0);
    const { data: acts } = await staff.from("outbound_actions").select("id");
    expect(acts ?? []).toHaveLength(0);
  });

  it("Inhaber·in sieht unkritische Spalten, aber keine Geheimnisse und kein fremdes Studio", async () => {
    const owner = await userDb(a.ownerEmail);
    const { data } = await owner.from("chatwoot_links").select("account_id, status");
    expect(data).toEqual([{ account_id: accountA, status: "active" }]);
    const { error } = await owner.from("chatwoot_links").select("bot_token_ciphertext");
    expect(error).not.toBeNull();
    const { error: e2 } = await owner.from("chatwoot_links").select("webhook_token_hash");
    expect(e2).not.toBeNull();
    // Kanalstatus und Website-Code (kein Geheimnis) sind lesbar, der Einrichtungs-Token nicht
    const { error: e3 } = await owner.from("chatwoot_links").select("connected_channels, web_widget_token, channels_synced_at");
    expect(e3).toBeNull();
    const { error: e4 } = await owner.from("chatwoot_links").select("api_token_ciphertext");
    expect(e4).not.toBeNull();
  });

  it("Nutzer können Verknüpfungen weder anlegen noch ändern", async () => {
    const owner = await userDb(a.ownerEmail);
    const ins = await owner.from("chatwoot_links").insert({ business_id: a.businessId, account_id: 1, webhook_token_hash: "0".repeat(64) });
    expect(ins.error).not.toBeNull();
    const upd = await owner.from("chatwoot_links").update({ account_id: 2 }).eq("business_id", a.businessId).select("business_id");
    expect(upd.error !== null || (upd.data ?? []).length === 0).toBe(true);
  });

  it("Kanalfunktionen sind für angemeldete Nutzer gesperrt", async () => {
    const owner = await userDb(a.ownerEmail);
    const { error } = await owner.rpc("outbox_claim_messages", { p_business_id: a.businessId, p_limit: 5 });
    expect(error).not.toBeNull();
    const { error: e2 } = await owner.rpc("channel_apply_chatwoot_status", { p_business_id: a.businessId, p_conversation_id: a.conversationId, p_chatwoot_status: "resolved" });
    expect(e2).not.toBeNull();
  });
});
