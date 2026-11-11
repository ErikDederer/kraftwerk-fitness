import { expect, test } from "@playwright/test";

test("Einstellungen → Verbindungen: Zustand je Anbindung in einem Satz, auch bei 375 px", async ({ page }) => {
  await page.goto("/einstellungen#verbindungen");
  const card = page.locator("#verbindungen");
  await expect(card.getByRole("heading", { name: "Verbindungen" })).toBeVisible();
  const list = card.getByRole("list", { name: "Verbindungen" });
  // Demo: kein Sprachmodell, keine Zahlungen – ehrlich benannt statt still ersetzt
  await expect(list.getByRole("listitem", { name: "Sprachmodell: Nicht verbunden" })).toContainText("Demo: Die Assistentin antwortet nach festen Regeln");
  await expect(list.getByRole("listitem", { name: "Online-Zahlung: Nicht verbunden" })).toContainText("Demo: Es werden keine Zahlungen ausgelöst.");
  await expect(list.getByRole("listitem", { name: "E-Mail an dich: Nicht verbunden" })).toContainText("Demo: Es werden keine E-Mails verschickt.");

  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/einstellungen#verbindungen");
  await expect(card.getByRole("heading", { name: "Verbindungen" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});
