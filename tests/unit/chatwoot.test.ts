import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createChatwootHttpClient, ChatwootApiError } from "@/server/chatwoot/client";
import { classifyChatwootEvent, mapChannel } from "@/server/chatwoot/payload";
import { verifyChatwootSignature } from "@/server/chatwoot/signature";
import { decryptSecret, encryptSecret, newToken, parseEncryptionKey, sha256Hex } from "@/server/crypto/secretbox";

const incoming = {
  event: "message_created",
  id: 101,
  content: "Hallo, habt ihr Sonntag offen?",
  message_type: "incoming",
  private: false,
  sender: { id: 55, name: "Test Person", type: "contact", phone_number: "+493023125999" },
  account: { id: 7 },
  conversation: { id: 900, status: "pending", channel: "Channel::Whatsapp" },
};

describe("Chatwoot-Ereignisse einordnen", () => {
  it("Kundennachricht mit Kanal, Kontakt und Telefonnummer", () => {
    expect(classifyChatwootEvent(incoming)).toEqual({
      kind: "customer_message",
      accountId: 7,
      messageId: 101,
      conversationId: 900,
      contactId: 55,
      contactName: "Test Person",
      phone: "+493023125999",
      channel: "whatsapp",
      text: "Hallo, habt ihr Sonntag offen?",
      hasAttachments: false,
      fromAd: false,
    });
    // Click-to-WhatsApp: Meta hängt ein referral an
    expect(classifyChatwootEvent({ ...incoming, content_attributes: { referral: { source_type: "ad", ctwa_clid: "x" } } })).toMatchObject({ kind: "customer_message", fromAd: true });
  });

  it("numerischer message_type wird ebenfalls erkannt", () => {
    expect(classifyChatwootEvent({ ...incoming, message_type: 0 }).kind).toBe("customer_message");
  });

  it("private Notizen und Bot-Echos werden ignoriert", () => {
    expect(classifyChatwootEvent({ ...incoming, private: true })).toEqual({ kind: "ignore", reason: "private_note" });
    expect(
      classifyChatwootEvent({ ...incoming, message_type: "outgoing", sender: { id: 3, name: "Tresa", type: "agent_bot" } }),
    ).toEqual({ kind: "ignore", reason: "not_human_outgoing" });
  });

  it("Vorlage aus „Kunden zurückholen“ ist keine Übernahme durch das Team", () => {
    const e = classifyChatwootEvent({
      ...incoming,
      message_type: "outgoing",
      sender: { id: 9, name: "Einrichtung", type: "user" },
      additional_attributes: { template_params: { name: "reaktivierung", language: "de" } },
    });
    expect(e).toEqual({ kind: "ignore", reason: "campaign_template" });
  });

  it("Antwort einer Mitarbeiterin wird als Team-Nachricht erkannt", () => {
    const e = classifyChatwootEvent({ ...incoming, id: 102, content: "Hi, hier ist Sam", message_type: "outgoing", sender: { id: 9, name: "Sam", type: "user" } });
    expect(e).toMatchObject({ kind: "staff_message", messageId: 102, conversationId: 900, authorName: "Sam", text: "Hi, hier ist Sam" });
  });

  it("Statuswechsel", () => {
    expect(classifyChatwootEvent({ event: "conversation_status_changed", id: 900, status: "resolved" })).toMatchObject({
      kind: "status_changed",
      conversationId: 900,
      status: "resolved",
    });
    expect(classifyChatwootEvent({ event: "conversation_resolved", id: 900 })).toMatchObject({ status: "resolved" });
    expect(classifyChatwootEvent({ event: "conversation_status_changed", id: 900, status: "weird" }).kind).toBe("ignore");
  });

  it("leere Nachrichten, unbekannte Ereignisse und Unsinn werden ignoriert", () => {
    expect(classifyChatwootEvent({ ...incoming, content: "  " }).kind).toBe("ignore");
    expect(classifyChatwootEvent({ ...incoming, content: "", attachments: [{ id: 1 }] }).kind).toBe("customer_message");
    expect(classifyChatwootEvent({ event: "contact_created" }).kind).toBe("ignore");
    expect(classifyChatwootEvent(null).kind).toBe("ignore");
    expect(classifyChatwootEvent({ event: "message_created", id: "x" }).kind).toBe("ignore");
  });

  it("Kanäle", () => {
    expect(mapChannel("Channel::Instagram")).toBe("instagram");
    expect(mapChannel("Channel::FacebookPage")).toBe("facebook");
    expect(mapChannel("Channel::WebWidget")).toBe("web");
    expect(mapChannel("Channel::Api")).toBe("other");
    expect(mapChannel(undefined)).toBe("other");
  });
});

describe("Webhook-Signatur", () => {
  const secret = "geheim-nur-test";
  const body = JSON.stringify(incoming);
  const now = 1_800_000_000_000;
  const ts = String(now / 1000);
  const sig = `sha256=${createHmac("sha256", secret).update(`${ts}.${body}`).digest("hex")}`;

  it("gültig", () => {
    expect(verifyChatwootSignature({ rawBody: body, signature: sig, timestamp: ts, secret, nowMs: now })).toBe(true);
  });
  it("manipulierter Inhalt, falsches Secret, fehlender Header", () => {
    expect(verifyChatwootSignature({ rawBody: body + " ", signature: sig, timestamp: ts, secret, nowMs: now })).toBe(false);
    expect(verifyChatwootSignature({ rawBody: body, signature: sig, timestamp: ts, secret: "anders", nowMs: now })).toBe(false);
    expect(verifyChatwootSignature({ rawBody: body, signature: null, timestamp: ts, secret, nowMs: now })).toBe(false);
  });
  it("zu alter Zeitstempel (Wiedereinspielung)", () => {
    expect(verifyChatwootSignature({ rawBody: body, signature: sig, timestamp: ts, secret, nowMs: now + 10 * 60_000 })).toBe(false);
  });
});

describe("Verschlüsselung von Zugangsdaten", () => {
  const key = parseEncryptionKey(Buffer.alloc(32, 7).toString("base64"))!;
  it("Hin- und Rückweg, zufälliger IV", () => {
    const a = encryptSecret("bot-token-123", key);
    const b = encryptSecret("bot-token-123", key);
    expect(a).not.toBe(b);
    expect(a).not.toContain("bot-token-123");
    expect(decryptSecret(a, key)).toBe("bot-token-123");
  });
  it("falscher Schlüssel oder Manipulation schlagen fehl", () => {
    const box = encryptSecret("x", key);
    expect(() => decryptSecret(box, Buffer.alloc(32, 8))).toThrow();
    expect(() => decryptSecret(box.slice(0, -2) + "AA", key)).toThrow();
  });
  it("Schlüssel muss 32 Byte haben", () => {
    expect(parseEncryptionKey(Buffer.alloc(16).toString("base64"))).toBeNull();
    expect(parseEncryptionKey(undefined)).toBeNull();
  });
  it("Token und Hash", () => {
    const t = newToken();
    expect(t.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(t.hash).toBe(sha256Hex(t.token));
  });
});

describe("Chatwoot-HTTP-Client", () => {
  function fakeFetch(responses: Record<string, unknown>, log: { url: string; init: RequestInit }[]) {
    return (async (url: string, init: RequestInit) => {
      log.push({ url, init });
      const key = `${init.method} ${new URL(url).pathname}`;
      if (!(key in responses)) return new Response("nope", { status: 404 });
      return new Response(JSON.stringify(responses[key]), { status: 200 });
    }) as unknown as typeof fetch;
  }

  it("sendet Nachrichten mit Token-Header und führt Labels zusammen", async () => {
    const log: { url: string; init: RequestInit }[] = [];
    const client = createChatwootHttpClient({
      baseUrl: "http://cw.local/",
      accountId: 7,
      token: "tok",
      fetch: fakeFetch(
        {
          "POST /api/v1/accounts/7/conversations/900/messages": { id: 4711 },
          "GET /api/v1/accounts/7/conversations/900/labels": { payload: ["vip"] },
          "POST /api/v1/accounts/7/conversations/900/labels": {},
          "POST /api/v1/accounts/7/conversations/900/toggle_status": {},
          "POST /api/v1/accounts/7/conversations/900/assignments": {},
        },
        log,
      ),
    });
    expect(await client.sendMessage(900, "Hallo")).toEqual({ id: 4711 });
    await client.addLabels(900, ["team-erforderlich", "vip"]);
    await client.toggleStatus(900, "open");
    await client.assignTeam(900, 3);
    expect((log[0].init.headers as Record<string, string>).api_access_token).toBe("tok");
    expect(JSON.parse(String(log[0].init.body))).toEqual({ content: "Hallo", message_type: "outgoing", private: false });
    // Vorlage (z. B. Terminerinnerung außerhalb des 24-Stunden-Fensters): Parameter im Format von Chatwoot
    await client.sendMessage(900, "Hallo Kim, kurze Erinnerung: Probetraining.", { template: { name: "termin_erinnerung", language: "de", category: "utility", params: ["Kim", "Probetraining"] } });
    expect(JSON.parse(String(log.at(-1)!.init.body))).toEqual({
      content: "Hallo Kim, kurze Erinnerung: Probetraining.",
      message_type: "outgoing",
      private: false,
      template_params: { name: "termin_erinnerung", category: "UTILITY", language: "de", processed_params: { "1": "Kim", "2": "Probetraining" } },
    });
    expect(JSON.parse(String(log[2].init.body))).toEqual({ labels: ["vip", "team-erforderlich"] });
    expect(JSON.parse(String(log[3].init.body))).toEqual({ status: "open" });
    expect(JSON.parse(String(log[4].init.body))).toEqual({ team_id: 3 });
  });

  it("Fehler enthalten keine Antwortinhalte", async () => {
    const client = createChatwootHttpClient({ baseUrl: "http://cw.local", accountId: 7, token: "t", fetch: fakeFetch({}, []) });
    const err = await client.sendMessage(900, "x").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ChatwootApiError);
    expect((err as Error).message).toBe("Chatwoot POST /:id/messages → 404");
  });
});
