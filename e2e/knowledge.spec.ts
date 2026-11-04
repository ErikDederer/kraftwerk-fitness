import { expect, test } from "@playwright/test";
import { newTestConversation, simSay } from "./helpers";

test("Geändertes Wissen wird sofort für Antworten verwendet", async ({ page }) => {
  await page.goto("/wissen");
  const field = page.getByRole("textbox", { name: "Was mitbringen?" });
  const original = await field.inputValue();
  const marker = `Bitte Hallenschuhe mitbringen (E2E ${Date.now()}).`;
  await field.fill(marker);
  await page.getByRole("region", { name: "Was mitbringen?" }).getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByText(/gilt ab der nächsten Antwort/)).toBeVisible();

  try {
    const { sim } = await newTestConversation(page);
    await simSay(page, "Was muss ich mitbringen?");
    await expect(sim.getByText(marker)).toBeVisible();
  } finally {
    await page.goto("/wissen");
    await page.getByRole("textbox", { name: "Was mitbringen?" }).fill(original);
    await page.getByRole("region", { name: "Was mitbringen?" }).getByRole("button", { name: "Speichern" }).click();
    await expect(page.getByText(/gilt ab der nächsten Antwort/).first()).toBeVisible();
  }
});

test("Trainer·innen und buchbare Zeiten pflegen", async ({ page }) => {
  await page.goto("/wissen");
  await page.getByLabel("Neue Trainer·in").fill("E2E Trainerin");
  await page.getByRole("button", { name: "Hinzufügen", exact: true }).click();
  await expect(page.getByText("E2E Trainerin")).toBeVisible();
  await expect(page.getByText("keine Zeiten – nicht buchbar").first()).toBeVisible();
  const block = page.locator("div", { has: page.getByText("E2E Trainerin", { exact: true }) }).filter({ has: page.getByRole("button", { name: "Zeit hinzufügen" }) }).last();
  await block.getByLabel("Tag").selectOption({ label: "Sa" });
  await block.getByLabel("von").fill("09:00");
  await block.getByLabel("bis").fill("12:00");
  await block.getByRole("button", { name: "Zeit hinzufügen" }).click();
  await expect(page.getByText("Sa 09:00–12:00").first()).toBeVisible();
});
