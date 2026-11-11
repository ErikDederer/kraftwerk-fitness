import { expect, test } from "@playwright/test";
import { newTestConversation, simSay } from "./helpers";

test("Export und Anonymisierung eines Kontakts", async ({ page }) => {
  const { contactName } = await newTestConversation(page);
  await simSay(page, "Wann habt ihr geöffnet?");
  await page.keyboard.press("Escape");

  await page.goto(`/kontakte?q=${encodeURIComponent(contactName)}`);
  await page.getByRole("list", { name: "Kontakte" }).getByRole("link").first().click();
  const row = page.getByRole("complementary", { name: "Kontaktkarte" });
  const download = page.waitForEvent("download");
  await row.getByRole("button", { name: "Export" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^kontakt-.*\.json$/);

  await row.getByRole("button", { name: "Anonymisieren" }).click();
  const dialog = page.getByRole("dialog");
  const confirm = dialog.getByRole("button", { name: "Endgültig anonymisieren" });
  await expect(confirm).toBeDisabled();
  await dialog.getByRole("textbox").fill(contactName);
  await confirm.click();
  await expect(page.getByText("Kontakt anonymisiert.")).toBeVisible();
  await page.goto(`/kontakte?q=${encodeURIComponent(contactName)}`);
  await expect(page.getByRole("list", { name: "Kontakte" })).toHaveCount(0);
});

test("Einwilligung erfassen: „Wie erhalten?“ ist Pflicht, Nachweis mit Zeitpunkt", async ({ page }) => {
  const { contactName } = await newTestConversation(page);
  await page.keyboard.press("Escape");

  await page.goto(`/kontakte?q=${encodeURIComponent(contactName)}`);
  await page.getByRole("list", { name: "Kontakte" }).getByRole("link").first().click();
  const card = page.getByRole("complementary", { name: "Kontaktkarte" });
  const werbung = card.locator("section", { hasText: "Werbung" });
  await expect(werbung.getByText("Keine Einwilligung")).toBeVisible();
  // Ohne Einwilligung gibt es nichts zu widerrufen
  await expect(werbung.getByRole("button", { name: "Widerspruch erfassen" })).toHaveCount(0);
  await werbung.getByRole("button", { name: "Einwilligung erfassen" }).click();

  const dialog = page.getByRole("dialog", { name: "Einwilligung für Werbung" });
  await dialog.getByRole("button", { name: "Speichern" }).click();
  await expect(dialog.getByRole("alert")).toHaveText(/wie du die Einwilligung erhalten hast/);
  await dialog.getByLabel("Am Empfang (mündlich)").check();
  await dialog.getByLabel(/Notiz/).fill("beim Probetraining");
  await dialog.getByRole("button", { name: "Speichern" }).click();

  await expect(page.getByText("Einwilligung gespeichert.")).toBeVisible();
  await expect(werbung.getByText(/Eingewilligt am \d{2}\.\d{2}\.\d{4}.*Am Empfang \(mündlich\) \(„beim Probetraining“\)/)).toBeVisible();
  await expect(werbung.getByRole("button", { name: "Einwilligung erfassen" })).toHaveCount(0);
  await expect(werbung.getByRole("button", { name: "Widerspruch erfassen" })).toBeVisible();
});
