import { expect, test } from "@playwright/test";

test("Telefon: Navigation über Menü, Liste → Gespräch → zurück", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Navigation öffnen" }).click();
  await page.getByRole("dialog").getByRole("link", { name: "Nachrichten" }).click();
  await expect(page.getByRole("heading", { name: "Nachrichten" })).toBeVisible();
  await page.getByRole("list", { name: "Gespräche" }).getByRole("link").first().click();
  await expect(page.getByRole("button", { name: "Testchat", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Gesprächsliste" })).toBeHidden();
  await page.getByRole("link", { name: "Zurück zur Liste" }).click();
  await expect(page.getByRole("list", { name: "Gespräche" })).toBeVisible();

  await page.goto("/kalender");
  await expect(page.getByRole("heading", { name: "Kalender" })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  expect(overflow).toBe(false);
});
