import { expect, test, type Page } from "@playwright/test";
import { newTestConversation, simSay } from "./helpers";

async function switchBusiness(page: Page, label: string) {
  await page.goto("/start");
  await page.getByLabel("Betrieb", { exact: true }).first().selectOption({ label });
  await expect(page.getByLabel("Betrieb", { exact: true }).first().locator("option:checked")).toHaveText(label);
  await page.waitForLoadState("networkidle");
}

/** Tag.Monat. in deutscher Zeit, `offset` Tage ab heute */
function dm(offset: number) {
  const d = new Date(Date.now() + offset * 86_400_000);
  const [day, month] = new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", day: "numeric", month: "numeric" }).format(d).split(".");
  return `${day}.${month}.`;
}

test("Hotel: Begriffe aus dem Paket, Testchat bucht 2 Nächte, Belegungsplan zeigt sie als Test", async ({ page }) => {
  await switchBusiness(page, "Demo-Hotel am See");
  try {
    const nav = page.getByRole("navigation", { name: "Hauptnavigation" });
    for (const name of ["Buchungen", "Zimmer", "Gäste"]) await expect(nav.getByRole("link", { name, exact: true })).toBeVisible();

    // Belegungsplan: Zimmer als Zeilen, die Demo-Aufenthalte als Balken
    await nav.getByRole("link", { name: "Buchungen", exact: true }).click();
    const plan = page.getByRole("table", { name: "Belegungsplan" });
    await expect(plan.getByRole("rowheader").filter({ hasText: "Zimmer 102 (Doppel)" })).toBeVisible();
    await expect(plan.getByRole("button", { name: /Familie Okafor, Zimmer 201 \(Familie\), .*\(3 Nächte\)/ })).toBeVisible();
    await expect(page.getByText(/Heute belegt: \d von 4/)).toBeVisible();

    // Zimmer: tageweise buchbar → keine Wochenzeiten
    await nav.getByRole("link", { name: "Zimmer", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Zimmer" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Zeit hinzufügen" })).toHaveCount(0);

    // Testchat: Doppelzimmer für 2 Personen, 2 Nächte
    const { sim } = await newTestConversation(page);
    await simSay(page, `Habt ihr vom ${dm(7)} bis ${dm(9)} ein Doppelzimmer für 2 Personen frei?`);
    await expect(sim.getByText(/\(2 Nächte\) für 2 Personen ist frei/)).toBeVisible();
    await simSay(page, "1");
    await expect(sim.getByText(/Soll ich das verbindlich buchen\?/)).toBeVisible();
    await simSay(page, "Ja");
    await expect(sim.getByText(/Zimmer 10[23] \(Doppel\), .*\(2 Nächte\), ist bestätigt/)).toBeVisible();
    await page.keyboard.press("Escape");

    // Im Belegungsplan als Test gekennzeichnet; Details nennen den Zeitraum
    await page.goto("/termine");
    const bar = page.getByRole("table", { name: "Belegungsplan" }).getByRole("button", { name: /\(2 Nächte\), Testbuchung$/ }).first();
    await expect(bar).toBeVisible();
    await expect(bar).toContainText("Test");
    await bar.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText(/Testbuchung aus dem Testchat – blockiert nichts Echtes/)).toBeVisible();
    await expect(dialog.getByText("2", { exact: true })).toBeVisible();
    await page.keyboard.press("Escape");

    // 375 px: Liste statt Raster, ohne horizontales Scrollen
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/termine");
    await expect(page.getByRole("button", { name: /Familie Okafor/ })).toBeVisible();
    await expect(page.getByRole("table", { name: "Belegungsplan" })).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  } finally {
    await page.setViewportSize({ width: 1440, height: 900 });
    await switchBusiness(page, "Demo-Studio Nord");
  }
});
