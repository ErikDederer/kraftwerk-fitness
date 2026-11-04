import { expect, test } from "@playwright/test";

test("Kampagnen: Import mit Einwilligung und Reaktivierung in kleinen Paketen", async ({ page }) => {
  await page.goto("/kampagnen");
  await expect(page.getByRole("heading", { level: 1, name: "Kampagnen" })).toBeVisible();
  await expect(page.getByText("Pro (449,00 €/Monat)")).toBeVisible();

  // Import (fiktive Daten)
  const csv = "Name;Telefon;Einwilligung;Letzter Besuch\nPia Import;0170 5550001;ja;01.01.2026\nRon Import;0170 5550002;nein;01.01.2026\nKaputt;12;ja;\n";
  await page.getByLabel("Excel- oder CSV-Datei").setInputFiles({ name: "kontakte.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await page.getByLabel(/Ich bestätige/).check();
  await page.getByRole("button", { name: "Importieren" }).click();
  await expect(page.getByText(/Neu: 2 · Aktualisiert: 0 · Einwilligung gespeichert: 1/)).toBeVisible();
  await expect(page.getByText("Zeile 4: Telefonnummer ungültig")).toBeVisible();

  // Reaktivierung: Seed enthält 3 inaktive Mitglieder mit Einwilligung (+ Pia aus dem Import, letzter Besuch 01.01.2026)
  await page.getByLabel("Name", { exact: true }).fill("Reaktivierung E2E");
  await page.getByRole("button", { name: "Kampagne anlegen" }).click();
  await expect(page.getByText(/Kampagne angelegt – 4 Empfänger·innen vorgemerkt/)).toBeVisible();
  await page.getByRole("button", { name: "Starten" }).first().click();
  await expect(page.getByText(/Erstes Paket: 4 gesendet/)).toBeVisible();
  await page.reload();
  await expect(page.getByText(/abgeschlossen · Vorlage reaktivierung_herbst · gesendet 4/)).toBeVisible();

  // Zweite Kampagne im selben Quartal: niemand wird erneut angeschrieben
  await page.getByLabel("Name", { exact: true }).fill("Zweiter Versuch");
  await page.getByRole("button", { name: "Kampagne anlegen" }).click();
  await expect(page.getByText(/4 Empfänger·innen vorgemerkt/).first()).toBeVisible();
  await page.getByRole("button", { name: "Starten" }).first().click();
  await expect(page.getByText(/Erstes Paket: 0 gesendet/)).toBeVisible();
});
