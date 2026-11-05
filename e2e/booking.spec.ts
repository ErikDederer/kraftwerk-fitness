import { expect, test } from "@playwright/test";
import { newTestConversation, simSay } from "./helpers";

test("A: Probetraining im Testchat buchen – Testbuchung blockiert keinen echten Termin", async ({ page }) => {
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
  await expect(card.getByText(/Testbuchung – blockiert keinen echten Termin/)).toBeVisible();

  // Im Kalender erscheint der Testkontakt nicht; der Slot bleibt für echte Kund·innen frei
  await page.getByRole("link", { name: "Termine" }).first().click();
  await page.getByRole("link", { name: "Nächste Woche" }).click();
  await expect(page.getByRole("heading", { name: "Termine", level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: `Probetraining mit ${contactName}` })).toHaveCount(0);
});

test("Wochenraster: Termin zeigt Uhrzeit und Name, Details per Klick", async ({ page }) => {
  await page.goto("/termine", { waitUntil: "networkidle" });
  const grid = page.locator("div.md\\:block").first();
  const block = grid.getByRole("button", { name: / mit .+, \d{2}:\d{2}–\d{2}:\d{2}, / }).first();
  if ((await block.count()) === 0) {
    await page.getByRole("link", { name: "Nächste Woche" }).click();
    await page.waitForURL(/woche=/);
    await page.waitForLoadState("networkidle");
  }
  await expect(block).toBeVisible();
  const label = (await block.getAttribute("aria-label"))!;
  const name = label.split(" mit ")[1].split(",")[0];
  await expect(block).toContainText(new RegExp(`\\d{2}:\\d{2} ${name.split(" ")[0]}`));
  await block.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(name, { exact: true })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Termin absagen" })).toBeVisible();
});
