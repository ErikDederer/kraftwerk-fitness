import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * Aufgabe 56: axe ohne schwere Befunde und 375 px ohne waagerechtes Scrollen – für alle Seiten in allen Demo-Betrieben
 * (Fitness, Friseur, Restaurant, Hotel, Handwerk – jeweils mit den Ansichten ihres Buchungsmodells).
 */
const BUSINESSES = ["Demo-Studio Nord", "Demo-Salon Schnittpunkt", "Demo-Restaurant Lindenhof", "Demo-Hotel am See", "Demo-Handwerk Meister Klein"];
const PAGES = ["/start", "/gespraeche", "/termine", "/ressourcen", "/kontakte", "/zurueckholen", "/assistentin", "/einstellungen"];

async function switchBusiness(page: Page, label: string) {
  await page.goto("/start");
  await page.getByLabel("Betrieb", { exact: true }).first().selectOption({ label });
  await expect(page.getByLabel("Betrieb", { exact: true }).first().locator("option:checked")).toHaveText(label);
  await page.waitForLoadState("networkidle");
}

for (const business of BUSINESSES) {
  test(`${business}: alle Seiten ohne schwere axe-Befunde und bei 375 px ohne waagerechtes Scrollen`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await switchBusiness(page, business);
    const findings: string[] = [];
    for (const path of PAGES) {
      await page.setViewportSize({ width: 1280, height: 900 });
      const res = await page.goto(path);
      // Seiten, die es in diesem Buchungsmodell nicht gibt (z. B. Ressourcen ohne Kalender), leiten um oder fehlen
      if (!res || res.status() >= 400) continue;
      await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
      const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
      for (const v of results.violations.filter((x) => x.impact === "serious" || x.impact === "critical")) {
        findings.push(`${path} · ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 2).join(", ")}`);
      }
      await page.setViewportSize({ width: 375, height: 812 });
      await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      if (overflow > 0) findings.push(`${path} · 375 px: ${overflow} px zu breit`);
    }
    expect(findings).toEqual([]);
  });
}
