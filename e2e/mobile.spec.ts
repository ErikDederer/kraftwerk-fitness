import { expect, test } from "@playwright/test";

test("Telefon: Navigation über Menü, Liste → Gespräch → zurück", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Navigation öffnen" }).click();
  await page.getByRole("dialog").getByRole("link", { name: "Gespräche" }).click();
  await expect(page.getByRole("heading", { name: "Gespräche" })).toBeVisible();
  // Testgespräche (mit Testchat) stehen im Filter „Test“
  await page.getByRole("link", { name: "Test", exact: true }).click();
  await expect(page).toHaveURL(/test=1/);
  await page.getByRole("list", { name: "Gespräche" }).getByRole("link").first().click();
  await expect(page.getByRole("button", { name: "Testchat", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Gesprächsliste" })).toBeHidden();
  await page.getByRole("link", { name: "Zurück zur Liste" }).click();
  await expect(page.getByRole("list", { name: "Gespräche" })).toBeVisible();

  await page.goto("/termine");
  await expect(page.getByRole("heading", { name: "Termine" })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  expect(overflow).toBe(false);
});

test("Telefon: Termine beginnen mit „Heute“, Antwortfeld ohne Tastenkürzel, Systemhinweis ohne Komma", async ({ page }) => {
  await page.goto("/termine");
  const days = page.locator("ol").filter({ has: page.getByRole("heading", { level: 2 }) }).first();
  await expect(days.getByRole("heading", { level: 2 }).first()).toHaveText("Heute");

  await page.goto("/gespraeche?status=team_required");
  await page.getByRole("list", { name: "Gespräche" }).getByRole("link").first().click();
  await expect(page.getByRole("textbox", { name: "Antwort als Team" })).toBeVisible();
  await expect(page.getByText("Strg/⌘ + Enter", { exact: false })).toBeHidden();
  const note = page.getByRole("list", { name: "Nachrichtenverlauf" }).getByText(/An das Team übergeben/).first();
  await expect(note).toBeVisible();
  expect(await note.textContent()).not.toMatch(/,\s*\d{2}\.\d{2}\./);
  await expect(note).toContainText(/· \d{2}\.\d{2}\. \d{2}:\d{2}/);
});
