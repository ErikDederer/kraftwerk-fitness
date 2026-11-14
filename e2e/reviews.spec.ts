import { expect, test } from "@playwright/test";
import { newTestConversation, simSay } from "./helpers";

test("Bewertungsbitte: Standard aus, braucht einen Link; eingeschaltet fragt die Assistentin nach der Buchung um Erlaubnis", async ({ page }) => {
  await page.goto("/assistentin");
  await page.getByText("Verhalten", { exact: true }).click();
  const toggle = page.getByLabel("Nach dem Termin um eine Bewertung bitten");
  const link = page.getByLabel("Link zu deiner Bewertungsseite");
  await expect(toggle).not.toBeChecked();
  try {
    await toggle.click();
    await expect(page.getByText("Trag zuerst den Link zu deiner Bewertungsseite ein.")).toBeVisible();
    await link.fill("https://bewertung.example.test/studio-nord");
    await toggle.click();
    await expect(page.getByText(/fragt nach der Buchung, ob sie um eine Bewertung bitten darf/)).toBeVisible();
    await expect(toggle).toBeChecked();

    const { sim } = await newTestConversation(page);
    await simSay(page, "Hallo, ich möchte ein Probetraining buchen.");
    await simSay(page, "Nächste Woche vormittags");
    await simSay(page, "1");
    await simSay(page, "Ja");
    await expect(sim.getByText(/ist bestätigt/)).toBeVisible();
    await expect(sim.getByText(/Darf ich dich nach deinem Termin einmal um eine Bewertung bitten\?/)).toBeVisible();
    await simSay(page, "Nein");
    await expect(sim.getByText(/ich frage nicht nach einer Bewertung/)).toBeVisible();
  } finally {
    await page.goto("/assistentin");
    await page.getByText("Verhalten", { exact: true }).click();
    const t = page.getByLabel("Nach dem Termin um eine Bewertung bitten");
    if (await t.isChecked()) {
      await t.click();
      await expect(page.getByText("Gespeichert.", { exact: true })).toBeVisible();
    }
  }
});
