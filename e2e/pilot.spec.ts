import { loadEnvConfig } from "@next/env";
import { expect, test } from "@playwright/test";

/**
 * Pilot-Szenarien über echte HTTP-Endpunkte (Demo-Modus: Chatwoot-Mock-Client, kein echter Versand).
 * 1. Studio verbindet die Team-Inbox (Webhook-URL) → 2. Kundin schreibt über den Kanal →
 * 3. Assistenz antwortet → 4. Wunsch nach Mensch → Übergabe → 5. Team antwortet in der Inbox → KI schweigt →
 * 6. „resolved“ schließt das Gespräch → 7. Scheduler-Takt läuft mit CRON_SECRET.
 */
loadEnvConfig(process.cwd());

let counter = Math.floor(Date.now() / 1000) % 1_000_000;
const ids = () => ++counter;

test("Pilot: Kanal-Nachricht → Antwort → Übergabe → Team → Abschluss", async ({ page, request }) => {
  // 1. Verbindung anlegen bzw. Webhook-URL neu erzeugen (Inhaber·in)
  await page.goto("/einstellungen");
  await expect(page.getByRole("heading", { level: 1, name: "Einstellungen" })).toBeVisible();
  await page.getByText("Erweitert", { exact: true }).click();
  const adv = page.locator("details", { hasText: "Technische Einstellungen" });
  await expect(adv.getByLabel("Inbox-Account-ID")).toBeVisible();
  const accountId = 600_000 + (counter % 99_999);
  const hasLink = await adv.getByRole("button", { name: "Webhook-URL neu erzeugen" }).isVisible();
  if (hasLink) {
    await adv.getByRole("button", { name: "Webhook-URL neu erzeugen" }).click();
  } else {
    await adv.getByLabel("Inbox-Account-ID").fill(String(accountId));
    await adv.getByRole("button", { name: "Verbinden" }).click();
  }
  const url = (await page.locator("code", { hasText: "/api/channels/chatwoot/" }).textContent())!.trim();
  const path = new URL(url).pathname;
  const account = Number(await adv.getByLabel("Inbox-Account-ID").inputValue()) || accountId;

  const conversationId = 50_000 + ids();
  const contactId = 70_000 + ids();
  const incoming = (content: string) => ({
    event: "message_created",
    id: ids(),
    content,
    message_type: "incoming",
    private: false,
    sender: { id: contactId, name: "Pilot Kundin (fiktiv)", type: "contact" },
    account: { id: account },
    conversation: { id: conversationId, status: "pending", channel: "Channel::WebWidget" },
  });

  // Unbekanntes Token → 404
  expect((await request.post("/api/channels/chatwoot/unbekanntes-token-1234567890", { data: incoming("x") })).status()).toBe(404);

  // 2./3. Kundin fragt → Assistenz antwortet (Verarbeitung nach der Antwort)
  const r1 = await request.post(path, { data: incoming("Wann habt ihr am Wochenende geöffnet?") });
  expect(r1.status()).toBe(200);
  expect(await r1.json()).toEqual({ accepted: "customer_message" });

  await expect(async () => {
    await page.goto("/gespraeche");
    await page.getByRole("link", { name: /Pilot Kundin/ }).first().click();
    await expect(page.getByText(/Samstag und Sonntag/).first()).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 20_000 });

  // 4. Wunsch nach einem Menschen → Übergabe
  await request.post(path, { data: incoming("Ich möchte mit einem Mitarbeiter sprechen.") });
  await expect(async () => {
    await page.reload();
    await expect(page.getByText("Team erforderlich").first()).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 20_000 });

  // 5. Team antwortet in der Inbox → Übernahme, Assistenz schweigt
  const staff = await request.post(path, {
    data: {
      ...incoming("Hallo, hier ist das Team – wie können wir helfen?"),
      message_type: "outgoing",
      sender: { id: 3, name: "Sam (Inbox)", type: "user" },
    },
  });
  expect(await staff.json()).toEqual({ accepted: "staff_message" });
  await page.reload();
  await expect(page.getByText("Vom Team übernommen").first()).toBeVisible();
  await request.post(path, { data: incoming("Danke!") });
  await page.reload();
  await expect(page.getByText("Danke!").first()).toBeVisible();

  // 6. In der Inbox gelöst → abgeschlossen
  await request.post(path, { data: { event: "conversation_status_changed", id: conversationId, status: "resolved", account_id: account } });
  await page.reload();
  await expect(page.getByText("Abgeschlossen").first()).toBeVisible();
});

test("Pilot: Scheduler-Takt nur mit Secret", async ({ request }) => {
  expect((await request.post("/api/cron/tick")).status()).toBe(401);
  const secret = process.env.CRON_SECRET;
  test.skip(!secret, "CRON_SECRET nicht gesetzt");
  const res = await request.post("/api/cron/tick", { headers: { Authorization: `Bearer ${secret}` } });
  expect(res.status()).toBe(200);
  const body = await res.json();
  expect(body.jobs.map((j: { job: string }) => j.job)).toEqual(["followups", "booking-reminders", "waitlist", "review-requests", "outbox", "campaigns", "budget", "test-bookings", "overage", "calendar", "weekly-report", "meta-templates", "lead-first-contact", "deposits", "business-deletion"]);
  expect(body.ok).toBe(true);
});

test("Pilot: Healthcheck", async ({ request }) => {
  const res = await request.get("/api/health");
  expect(res.status()).toBe(200);
  // je Abhängigkeit nur ok/down/not_configured – keine Werte, keine Fehlertexte
  const body = await res.json();
  expect(body.status).toMatch(/^(ok|degraded)$/);
  expect(body.checks).toMatchObject({ config: "ok", database: "ok" });
  expect(Object.keys(body.checks).sort()).toEqual(["chatwoot", "config", "database", "redis"]);
  for (const v of Object.values(body.checks)) expect(v).toMatch(/^(ok|down|not_configured)$/);
});

test("Meta-Webhook: ohne Einrichtung nicht erreichbar, nie mit Details", async ({ request }) => {
  const verify = await request.get("/api/channels/meta?hub.mode=subscribe&hub.verify_token=falsch&hub.challenge=123");
  expect([403, 404]).toContain(verify.status());
  expect(await verify.text()).not.toContain("123");
  const post = await request.post("/api/channels/meta", { data: { object: "page", entry: [] } });
  expect([401, 404]).toContain(post.status());
});
