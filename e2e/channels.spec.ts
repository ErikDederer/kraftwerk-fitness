import { expect, test } from "@playwright/test";

test("Kanäle: Studio mit der Team-Inbox verbinden und Webhook-URL einmalig sehen", async ({ page }) => {
  await page.goto("/kanaele");
  await expect(page.getByRole("heading", { level: 1, name: "Kanäle" })).toBeVisible();
  await expect(page.getByText("Demo-Modus: Antworten werden nur simuliert zugestellt")).toBeVisible();

  await page.getByLabel("Inbox-Account-ID").fill(String(700000 + Math.floor(Math.random() * 99999)));
  await page.getByLabel("Bot-Token").fill("nur-ein-test-token");
  await page.getByRole("button", { name: "Verbinden" }).click();
  await expect(page.getByText("Webhook-URL für den Agent Bot")).toBeVisible();
  await expect(page.locator("code", { hasText: "/api/channels/chatwoot/" })).toBeVisible();

  await page.reload();
  await expect(page.getByText("Webhook-URL für den Agent Bot")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Webhook-URL neu erzeugen" })).toBeVisible();
  await expect(page.getByText("aktiv", { exact: true })).toBeVisible();
});
