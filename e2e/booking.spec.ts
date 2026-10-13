import { expect, test } from "@playwright/test";
import { newTestConversation, simSay } from "./helpers";

test("A: Probetraining über den Chat buchen und im Kalender sehen", async ({ page }) => {
  const { sim, contactName } = await newTestConversation(page);

  await simSay(page, "Hallo, ich möchte ein Probetraining buchen.");
  await expect(sim.getByText(/An welchem Tag und zu welcher Tageszeit/)).toBeVisible();

  await simSay(page, "Nächste Woche nachmittags");
  await expect(sim.getByText(/Ich habe folgende freie Termine/)).toBeVisible();
  await expect(sim.getByText(/^1\. /m)).toBeVisible();

  await simSay(page, "1");
  await expect(sim.getByText(/Soll ich den Termin verbindlich buchen\?/)).toBeVisible();

  await simSay(page, "Ja");
  await expect(sim.getByText(/Dein Termin ist bestätigt/)).toBeVisible();
  await page.keyboard.press("Escape");

  const card = page.getByRole("complementary", { name: "Kundenkarte" });
  await expect(card.getByText(/Probetraining ·/)).toBeVisible();

  await page.getByRole("link", { name: "Kalender" }).first().click();
  await page.getByRole("link", { name: "Nächste Woche" }).click();
  await expect(page.getByRole("button", { name: new RegExp(`Probetraining mit ${contactName}`) }).first()).toBeVisible();
});
