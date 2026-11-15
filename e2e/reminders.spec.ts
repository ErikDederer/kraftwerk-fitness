import { expect, test } from "@playwright/test";
import { newTestConversation, simSay } from "./helpers";

test("Testchat: Termin buchen, verschieben und absagen – alles im selben Gespräch", async ({ page }) => {
  // Neun Nachrichten nacheinander – mehr Zeit als ein einzelner Schritt
  test.slow();
  const { sim } = await newTestConversation(page);
  await simSay(page, "Hallo, ich möchte ein Probetraining buchen.");
  await simSay(page, "Nächste Woche nachmittags");
  await expect(sim.getByText(/freie Zeiten gefunden/)).toBeVisible();
  await simSay(page, "1");
  await simSay(page, "Ja");
  await expect(sim.getByText(/ist bestätigt/)).toBeVisible();

  // Verschieben: der alte Termin bleibt, bis der neue steht
  await simSay(page, "Kann ich den Termin verschieben?");
  await expect(sim.getByText(/Gern, ich verschiebe: Probetraining/)).toBeVisible();
  await simSay(page, "Übernächste Woche vormittags");
  await expect(sim.getByText(/freie Zeiten gefunden/).last()).toBeVisible();
  await simSay(page, "1");
  await simSay(page, "Ja");
  await expect(sim.getByText(/Erledigt – verschoben auf: Probetraining/)).toBeVisible();
  await expect(sim.getByText(/Der bisherige Termin .* ist abgesagt/)).toBeVisible();

  // Absagen: erst nach ausdrücklichem „Ja“
  await simSay(page, "Ich muss den Termin leider doch absagen");
  await expect(sim.getByText(/Soll ich das wirklich absagen\?/)).toBeVisible();
  await simSay(page, "Ja");
  await expect(sim.getByText(/ist abgesagt/).last()).toBeVisible();
});

test("Einstellung „Erinnerung vor dem Termin“: Standard 1 Tag, umstellbar", async ({ page }) => {
  await page.goto("/assistentin");
  await page.getByText("Verhalten", { exact: true }).click();
  const select = page.getByLabel("Erinnerung vor dem Termin");
  await expect(select).toHaveValue("24");
  try {
    await select.selectOption({ label: "2 Stunden vorher" });
    await expect(page.getByText("Einstellungen gespeichert.")).toBeVisible();
    await page.reload();
    await page.getByText("Verhalten", { exact: true }).click();
    await expect(page.getByLabel("Erinnerung vor dem Termin")).toHaveValue("2");
  } finally {
    await page.getByLabel("Erinnerung vor dem Termin").selectOption({ label: "1 Tag vorher" });
    await expect(page.getByText("Einstellungen gespeichert.").first()).toBeVisible();
  }
});
