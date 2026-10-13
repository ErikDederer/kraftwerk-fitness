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
