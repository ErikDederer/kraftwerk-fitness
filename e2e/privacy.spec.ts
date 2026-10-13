import { expect, test } from "@playwright/test";
import { newTestConversation, simSay } from "./helpers";

test("Export und Anonymisierung eines Kontakts", async ({ page }) => {
  const { contactName } = await newTestConversation(page);
  await simSay(page, "Wann habt ihr geöffnet?");
  await page.keyboard.press("Escape");

  await page.goto(`/datenschutz?q=${encodeURIComponent(contactName)}`);
  const row = page.getByRole("row", { name: contactName });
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
  await page.goto(`/datenschutz?q=${encodeURIComponent(contactName)}`);
  await expect(page.getByRole("row", { name: contactName })).toHaveCount(0);
});
