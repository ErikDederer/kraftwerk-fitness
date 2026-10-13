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

test("B: Abschluss simulieren storniert die Erinnerung", async ({ page }) => {
  const name = await linkAndConsent(page);
  await page.goto("/mitgliedschaften");
  const row = page.getByRole("row", { name });
  await expect(row.getByText("Link gesendet")).toBeVisible();
  await expect(row.getByText("Geplant")).toBeVisible();

  const href = await row.getByRole("link", { name: "Demo-Seite" }).getAttribute("href");
  await page.goto(href!);
  await expect(page.getByText(/keine Zahlung ausgelöst und kein Vertrag geschlossen/)).toBeVisible();
  await page.getByRole("button", { name: "Abschluss simulieren" }).click();
  await expect(page.getByText("Anmeldung abgeschlossen")).toBeVisible();

  await page.goto("/mitgliedschaften");
  await expect(row.getByText("Anmeldung abgeschlossen").first()).toBeVisible();
  await expect(row.getByText("Storniert")).toBeVisible();
  await page.getByRole("button", { name: "24 Stunden simulieren" }).click();
  await expect(page.getByText(/Erinnerungen verarbeitet/)).toBeVisible();
  await expect(row.getByText("Storniert")).toBeVisible();
});

test("B: ohne Abschluss genau eine Erinnerung – auch bei wiederholtem Simulieren", async ({ page }) => {
  const name = await linkAndConsent(page);
  await page.goto("/mitgliedschaften");
  const row = page.getByRole("row", { name });
  await page.getByRole("button", { name: "24 Stunden simulieren" }).click();
  await expect(row.getByText("Gesendet")).toBeVisible();
  await page.getByRole("button", { name: "24 Stunden simulieren" }).click();
  await expect(page.getByText(/Erinnerungen verarbeitet: 0 gesendet/).first()).toBeVisible();

  await row.getByRole("link", { name }).click();
  const thread = page.getByRole("region", { name: "Gesprächsverlauf" });
  await expect(thread.getByText(/Dies ist die einzige Erinnerung/)).toHaveCount(1);
});
