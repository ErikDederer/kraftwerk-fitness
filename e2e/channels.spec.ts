import { expect, test } from "@playwright/test";

test("Kanäle: Team-Inbox-Verknüpfung ändern und Webhook-URL einmalig sehen", async ({ page }) => {
  await page.goto("/einstellungen");
  await expect(page.getByRole("heading", { level: 1, name: "Einstellungen" })).toBeVisible();
  const adv = page.locator("#erweitert");

  // Das Demo-Studio ist bereits verknüpft (Seed) – Account ändern und Webhook-URL neu erzeugen
  await adv.getByLabel("Inbox-Account-ID").fill(String(700000 + Math.floor(Math.random() * 99999)));
  await adv.getByLabel("Bot-Token").fill("nur-ein-test-token");
  await adv.getByRole("button", { name: "Änderungen speichern" }).click();
  await expect(page.getByText("Verbindung gespeichert.")).toBeVisible();
  await adv.getByRole("button", { name: "Webhook-URL neu erzeugen" }).click();
  await expect(page.getByText("Webhook-URL für den Agent Bot")).toBeVisible();
  await expect(page.locator("code", { hasText: "/api/channels/chatwoot/" })).toBeVisible();

  await page.reload();
  await expect(page.getByRole("list", { name: "Kanäle" }).getByRole("listitem", { name: "WhatsApp" })).toBeVisible();
  await expect(page.getByText("Webhook-URL für den Agent Bot")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Webhook-URL neu erzeugen" })).toBeVisible();
});

test("MCP: Zugang erzeugen und Werkzeuge über /api/mcp abrufen", async ({ page, request }) => {
  await page.goto("/einstellungen");
  const agentName = `E2E-Agent ${Date.now()}`;
  await page.getByLabel("Name des Zugangs").fill(agentName);
  await page.getByRole("button", { name: "Zugang erzeugen" }).click();
  const code = page.locator("code", { hasText: "tr_mcp_" });
  await expect(code).toBeVisible();
  const token = (await code.textContent())!.trim();

  const unauth = await request.post("/api/mcp", { data: { jsonrpc: "2.0", id: 1, method: "tools/list" } });
  expect(unauth.status()).toBe(401);

  const headers = { Authorization: `Bearer ${token}`, Accept: "application/json, text/event-stream" };
  const init = await request.post("/api/mcp", {
    headers,
    data: { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "e2e", version: "1" } } },
  });
  expect((await init.json()).result.serverInfo.name).toBe("tresen-ai");
  const notif = await request.post("/api/mcp", { headers, data: { jsonrpc: "2.0", method: "notifications/initialized" } });
  expect(notif.status()).toBe(202);

  const list = await (await request.post("/api/mcp", { headers, data: { jsonrpc: "2.0", id: 2, method: "tools/list" } })).json();
  const names = list.result.tools.map((t: { name: string }) => t.name);
  expect(names).toContain("knowledge_get");
  expect(names).not.toContain("chatwoot_reply");

  const call = await (
    await request.post("/api/mcp", { headers, data: { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "knowledge_get", arguments: { topic: "opening_hours" } } } })
  ).json();
  expect(call.result.isError).toBe(false);
  expect(call.result.structuredContent.business.name).toBe("Demo-Studio Nord");

  const row = page.getByRole("listitem").filter({ hasText: agentName });
  await row.getByRole("button", { name: "Widerrufen" }).click();
  await expect(row.getByText("widerrufen", { exact: true })).toBeVisible();
  const after = await request.post("/api/mcp", { headers, data: { jsonrpc: "2.0", id: 4, method: "tools/list" } });
  expect(after.status()).toBe(401);
});

test("Kanal-Assistent: eine Karte je Kanal, ein Knopf, Website-Code ohne technische Felder", async ({ page }) => {
  await page.goto("/einstellungen");
  const cards = page.getByRole("list", { name: "Kanäle" });
  const setup = page.getByRole("button", { name: "Jetzt einrichten" });
  if (await setup.isVisible()) {
    await setup.click();
    await expect(page.getByText("Demo: Team-Inbox simuliert eingerichtet.")).toBeVisible();
  }
  for (const name of ["WhatsApp", "Instagram", "Messenger", "Website-Chat"]) await expect(cards.getByRole("listitem", { name })).toBeVisible();
  // Keine IDs/Tokens außerhalb von „Erweitert“
  await expect(page.locator("#kanaele").getByLabel("Inbox-Account-ID")).toHaveCount(0);
  await expect(page.locator("#kanaele").getByLabel("Bot-Token")).toHaveCount(0);
  await expect(page.locator("#verbindungen").getByLabel("Inbox-Account-ID")).toHaveCount(0);
  await expect(page.locator("#erweitert").getByLabel("Inbox-Account-ID")).toBeVisible();

  // Verbunden: Konto sichtbar, „Trennen“ mit Bestätigung, danach wieder verbinden
  const insta = cards.getByRole("listitem", { name: "Instagram" });
  if (await insta.getByRole("button", { name: "Verbinden" }).isVisible()) {
    await insta.getByRole("button", { name: "Verbinden" }).click();
    await expect(page.getByText(/Demo: Instagram verbunden/)).toBeVisible();
  }
  await expect(insta.getByText("Verbunden", { exact: true })).toBeVisible();
  await expect(insta.getByText("@demostudio.nord")).toBeVisible();
  await insta.getByRole("button", { name: "Trennen" }).click();
  const dialog = page.getByRole("dialog", { name: "Instagram trennen?" });
  await dialog.getByRole("button", { name: "Abbrechen" }).click();
  await expect(insta.getByText("Verbunden", { exact: true })).toBeVisible();
  await insta.getByRole("button", { name: "Trennen" }).click();
  await dialog.getByRole("button", { name: "Trennen" }).click();
  await expect(insta.getByText("Nicht verbunden")).toBeVisible();
  await insta.getByRole("button", { name: "Verbinden" }).click();
  await expect(insta.getByText("Verbunden", { exact: true })).toBeVisible();

  // Website-Chat: neu verbunden → „Code noch nicht eingebaut“ bis zur ersten Nachricht
  const web = cards.getByRole("listitem", { name: "Website-Chat" });
  if (await web.getByRole("button", { name: "Trennen" }).isVisible()) {
    await web.getByRole("button", { name: "Trennen" }).click();
    await page.getByRole("dialog", { name: "Website-Chat trennen?" }).getByRole("button", { name: "Trennen" }).click();
  }
  await web.getByRole("button", { name: "Verbinden" }).click();
  await expect(web.getByText("Code noch nicht eingebaut")).toBeVisible();
  await expect(web.getByText("Verbunden", { exact: true })).toHaveCount(0);
  await expect(web.getByRole("button", { name: "Code kopieren" })).toBeVisible();
  await web.getByText("So fügst du den Code ein").click();
  for (const cms of ["WordPress:", "Wix:", "Jimdo:"]) await expect(web.getByText(cms)).toBeVisible();
  await expect(web.locator("pre")).toContainText("websiteToken");
});

test("Kanal-Karten bei 375 px ohne horizontales Scrollen", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/einstellungen");
  await expect(page.getByRole("heading", { name: "Kanäle" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
