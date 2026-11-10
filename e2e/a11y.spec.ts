import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const PAGES = ["/", "/start", "/gespraeche", "/termine", "/kontakte", "/zurueckholen", "/assistentin", "/einstellungen"];

for (const path of PAGES) {
  test(`Barrierefreiheit (axe, WCAG A/AA): ${path}`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    const serious = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(", ")}`)).toEqual([]);
  });
}

test("Barrierefreiheit: geöffnetes Gespräch", async ({ page }) => {
  await page.goto("/gespraeche");
  await page.getByRole("list", { name: "Gespräche" }).getByRole("link").first().click();
  await page.waitForURL(/c=/);
  // Erst prüfen, wenn das Gespräch geladen ist – sonst läuft axe in die Navigation
  await expect(page.getByRole("region", { name: "Gesprächsverlauf" }).getByRole("heading", { level: 2 })).toBeVisible();
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  const serious = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(", ")}`)).toEqual([]);
});

test("Tastatur: Skip-Link und sichtbarer Fokus", async ({ page }) => {
  await page.goto("/");
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Zum Inhalt springen" });
  await expect(skip).toBeFocused();
  await expect(skip).toBeVisible();
});
