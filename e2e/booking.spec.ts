import { expect, test } from "@playwright/test";
import { newTestConversation, simSay } from "./helpers";

test("A: Probetraining im Testchat buchen – Testbuchung blockiert keinen echten Termin", async ({ page }) => {
  const { sim, contactName } = await newTestConversation(page);

  await simSay(page, "Hallo, ich möchte ein Probetraining buchen.");
  await expect(sim.getByText(/An welchem Tag und zu welcher Tageszeit/)).toBeVisible();

  await simSay(page, "Nächste Woche nachmittags");
  await expect(sim.getByText(/Ich habe folgende freie Zeiten/)).toBeVisible();
  await expect(sim.getByText(/^1\. /m)).toBeVisible();

  await simSay(page, "1");
  await expect(sim.getByText(/Soll ich das verbindlich buchen\?/)).toBeVisible();

  await simSay(page, "Ja");
  await expect(sim.getByText(/ist bestätigt/)).toBeVisible();
  await page.keyboard.press("Escape");

  const card = page.getByRole("complementary", { name: "Kundenkarte" });
  await expect(card.getByText(/Probetraining ·/)).toBeVisible();
  await expect(card.getByText(/Testbuchung – blockiert nichts Echtes/)).toBeVisible();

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

test("Restaurant: Testchat reserviert einen Tisch für 4 Personen", async ({ page }) => {
  await page.goto("/start");
  await page.getByLabel("Betrieb", { exact: true }).first().selectOption({ label: "Demo-Restaurant Lindenhof" });
  await expect(page.getByRole("navigation", { name: "Hauptnavigation" }).getByRole("link", { name: "Reservierungen", exact: true })).toBeVisible();
  try {
    const { sim } = await newTestConversation(page);
    await simSay(page, "Habt ihr Dienstag um 19 Uhr einen Tisch für 4?");
    await expect(sim.getByText(/Ich habe folgende freie Zeiten gefunden \(Tischreservierung, 4 Personen\)/)).toBeVisible();
    // Nur Tische mit mindestens 4 Plätzen (Tisch 3, 4 oder 5 – Tisch 1 und 2 haben 2 Plätze)
    await expect(sim.getByText(/^1\. .*Tisch [345]/m)).toBeVisible();
    await simSay(page, "1");
    await expect(sim.getByText(/4 Personen/).last()).toBeVisible();
    await expect(sim.getByText(/Soll ich das verbindlich reservieren\?/)).toBeVisible();
    await simSay(page, "Ja");
    await expect(sim.getByText(/ist bestätigt/)).toBeVisible();
    await expect(sim.getByText(/4 Personen\) ist bestätigt/)).toBeVisible();
  } finally {
    await page.goto("/start");
    await page.getByLabel("Betrieb", { exact: true }).first().selectOption({ label: "Demo-Studio Nord" });
  }
});
