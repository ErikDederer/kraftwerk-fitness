import { expect, test, type Page } from "@playwright/test";
import { newTestConversation, simSay } from "./helpers";

async function linkAndConsent(page: Page) {
  const { sim, contactName } = await newTestConversation(page, "Instagram-Formular");
  await simSay(page, "Was kostet eine Mitgliedschaft?");
  await expect(sim.getByText(/Flex: 39,90 €/)).toBeVisible();
  await simSay(page, "Ja, schick mir den Link.");
  await expect(sim.getByText(/persönlicher Link zur Online-Anmeldung/)).toBeVisible();
  await expect(sim.getByText(/Darf ich dich in 24 Stunden/)).toBeVisible();
  await simSay(page, "Ja");
  await expect(sim.getByText(/ich melde mich einmal in 24 Stunden/)).toBeVisible();
  await page.keyboard.press("Escape");
  return contactName;
}

async function simulateDay(page: Page) {
  await page.getByRole("button", { name: "Demo-Menü" }).click();
  await page.getByRole("menuitem", { name: "24 Stunden simulieren" }).click();
}

async function openCard(page: Page, name: string) {
  await page.goto(`/kontakte?q=${encodeURIComponent(name)}`);
  await page.getByRole("list", { name: "Kontakte" }).getByRole("link", { name: new RegExp(name.replace(/[()]/g, "\\$&")) }).click();
  return page.getByRole("complementary", { name: "Kontaktkarte" });
}

test("B: Abschluss simulieren storniert die Erinnerung", async ({ page }) => {
  const name = await linkAndConsent(page);
  let card = await openCard(page, name);
  await expect(card.getByText("Link gesendet", { exact: true })).toBeVisible();
  await expect(card.getByText(/Erinnerung: Geplant/)).toBeVisible();

  const href = await card.getByRole("link", { name: "Demo-Seite" }).getAttribute("href");
  await page.goto(href!);
  await expect(page.getByText(/keine Zahlung ausgelöst und kein Vertrag geschlossen/)).toBeVisible();
  await page.getByRole("button", { name: "Abschluss simulieren" }).click();
  await expect(page.getByText("Anmeldung abgeschlossen")).toBeVisible();

  card = await openCard(page, name);
  await expect(card.getByText("Anmeldung abgeschlossen", { exact: true })).toBeVisible();
  await expect(card.getByText(/Erinnerung: Storniert/)).toBeVisible();
  await simulateDay(page);
  await expect(page.getByText(/Erinnerungen verarbeitet/)).toBeVisible();
  await expect(card.getByText(/Erinnerung: Storniert/)).toBeVisible();
});

test("B: ohne Abschluss genau eine Erinnerung – auch bei wiederholtem Simulieren", async ({ page }) => {
  const name = await linkAndConsent(page);
  const card = await openCard(page, name);
  await simulateDay(page);
  await expect(card.getByText(/Erinnerung: Gesendet/)).toBeVisible();
  await simulateDay(page);
  await expect(page.getByText(/Erinnerungen verarbeitet: 0 gesendet/).first()).toBeVisible();

  await card.getByRole("link", { name: "Gespräch öffnen" }).click();
  const thread = page.getByRole("region", { name: "Gesprächsverlauf" });
  await expect(thread.getByText(/Dies ist die einzige Erinnerung/)).toHaveCount(1);
});
