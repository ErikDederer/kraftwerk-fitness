import { expect, test, type Page } from "@playwright/test";
import { newTestConversation, simSay } from "./helpers";

async function switchBusiness(page: Page, label: string) {
  await page.goto("/start");
  await page.getByLabel("Betrieb", { exact: true }).first().selectOption({ label });
  await expect(page.getByLabel("Betrieb", { exact: true }).first().locator("option:checked")).toHaveText(label);
  await page.waitForLoadState("networkidle");
}

test("Handwerk: kein Kalender – der Testchat nimmt eine Anfrage auf, das Team arbeitet sie ab", async ({ page }) => {
  await switchBusiness(page, "Demo-Handwerk Meister Klein");
  try {
    const nav = page.getByRole("navigation", { name: "Hauptnavigation" });
    await expect(nav.getByRole("link", { name: "Anfragen", exact: true })).toBeVisible();
    await expect(nav.getByRole("link", { name: /Termine|Mitarbeitende|Monteur/ })).toHaveCount(0);

    // Seed: eine neue und eine laufende Anfrage; „Start“ weist auf die neue hin
    await expect(page.getByRole("link", { name: /Karla Wendt – neue Anfrage/ })).toBeVisible();
    await nav.getByRole("link", { name: "Anfragen", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Anfragen" })).toBeVisible();
    const list = page.getByRole("list", { name: "Anfragen" });
    await expect(list.getByRole("listitem", { name: "Anfrage von Karla Wendt" })).toContainText("Die Heizung im Bad wird nicht mehr richtig warm.");
    await expect(list.getByRole("listitem", { name: "Anfrage von Emre Aydin" })).toContainText("In Arbeit");

    // Im Testchat: Anliegen → Name → aufgenommen
    const { sim } = await newTestConversation(page);
    await simSay(page, "Unsere Heizung macht komische Geräusche.");
    await expect(sim.getByText(/Das gebe ich gern an unser Team weiter/)).toBeVisible();
    await expect(sim.getByText(/Wie heißt du\?/)).toBeVisible();
    // Die Telefonnummer kennt der Kanal bereits → danach wird nicht mehr gefragt
    await simSay(page, "Clara Brandt");
    await expect(sim.getByText(/Ich habe deine Anfrage an unser Team weitergegeben/)).toBeVisible();
    await expect(sim.getByText(/Telefonnummer oder E-Mail/)).toHaveCount(0);
    await expect(sim.getByText(/freie Zeiten/)).toHaveCount(0);
    await page.keyboard.press("Escape");

    // Die Anfrage steht in der Liste (als Test markiert) und lässt sich abarbeiten
    await page.goto("/termine");
    const all = page.getByRole("listitem", { name: "Anfrage von Clara Brandt" });
    const mine = all.first();
    await expect(mine).toContainText("Unsere Heizung macht komische Geräusche.");
    const before = await all.count();
    await expect(mine).toContainText("Test");
    await expect(mine).toContainText("Telefon oder E-Mail:");
    await mine.getByRole("button", { name: "Übernehmen" }).click();
    await expect(mine).toContainText("In Arbeit");
    await mine.getByRole("button", { name: "Erledigt" }).click();
    await expect(all).toHaveCount(before - 1);
    await page.getByRole("link", { name: "Erledigt", exact: true }).click();
    await expect(page.getByRole("listitem", { name: "Anfrage von Clara Brandt" }).first()).toBeVisible();

    // 375 px: ohne horizontales Scrollen
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/termine");
    await expect(page.getByRole("heading", { level: 1, name: "Anfragen" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  } finally {
    await page.setViewportSize({ width: 1440, height: 900 });
    await switchBusiness(page, "Demo-Studio Nord");
  }
});

test("Eigene Buchungssoftware: Link eintragen → kein Kalender, die Assistentin verschickt den Link", async ({ page }) => {
  await switchBusiness(page, "Demo-Salon Schnittpunkt");
  const link = "https://buchung.example.test/schnittpunkt";
  try {
    await page.goto("/assistentin");
    await page.getByText("Verhalten", { exact: true }).click();
    await page.getByLabel("Eigene Buchungssoftware").fill("http://unsicher.example.test");
    await page.getByLabel("Eigene Buchungssoftware").press("Enter");
    // Browser-Validierung lässt http zu → der Server lehnt mit einem klaren Satz ab
    await expect(page.getByText("Der Link muss mit https:// beginnen.")).toBeVisible();
    await page.getByLabel("Eigene Buchungssoftware").fill(link);
    await page.getByLabel("Eigene Buchungssoftware").press("Enter");
    await expect(page.getByText(/Buchungslink gespeichert/)).toBeVisible();

    const nav = page.getByRole("navigation", { name: "Hauptnavigation" });
    await expect(nav.getByRole("link", { name: "Stylist·innen", exact: true })).toHaveCount(0);
    await nav.getByRole("link", { name: "Termine", exact: true }).click();
    await expect(page.getByText(/Deine Assistentin verschickt deinen Buchungslink \(buchung\.example\.test\)/)).toBeVisible();

    const { sim } = await newTestConversation(page);
    await simSay(page, "Ich möchte morgen Nachmittag einen Termin buchen.");
    await expect(sim.getByText(link)).toBeVisible();
    await expect(sim.getByText(/Ich habe dir den Link zur Online-Buchung geschickt/)).toBeVisible();
    await expect(sim.getByText(/freie Zeiten gefunden/)).toHaveCount(0);
    await page.keyboard.press("Escape");
  } finally {
    // Link wieder entfernen → der eigene Kalender ist zurück
    await page.goto("/assistentin");
    await page.getByLabel("Eigene Buchungssoftware").fill("");
    await page.getByLabel("Eigene Buchungssoftware").press("Enter");
    await expect(page.getByText(/Buchungslink entfernt/)).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Hauptnavigation" }).getByRole("link", { name: "Stylist·innen", exact: true })).toBeVisible();
    await switchBusiness(page, "Demo-Studio Nord");
  }
});
