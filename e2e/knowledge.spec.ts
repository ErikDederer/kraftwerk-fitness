import { expect, test } from "@playwright/test";
import { newTestConversation, simSay } from "./helpers";

test("Geändertes Wissen wird sofort für Antworten verwendet", async ({ page }) => {
  await page.goto("/assistentin");
  const field = page.getByRole("textbox", { name: "Was sollen Neue mitbringen?" });
  const original = await field.inputValue();
  const marker = `Bitte Hallenschuhe mitbringen (E2E ${Date.now()}).`;
  await field.fill(marker);
  // Kein Speichern-Knopf: automatisch gespeichert, dezent bestätigt
  const region = page.getByRole("region", { name: "Was sollen Neue mitbringen?" });
  await expect(region.getByRole("button", { name: "Speichern" })).toHaveCount(0);
  await expect(region.getByRole("status")).toHaveText(/Gespeichert/);

  try {
    const { sim } = await newTestConversation(page);
    await simSay(page, "Was muss ich mitbringen?");
    await expect(sim.getByText(marker)).toBeVisible();
  } finally {
    await page.goto("/assistentin");
    await page.getByRole("textbox", { name: "Was sollen Neue mitbringen?" }).fill(original);
    await page.getByRole("textbox", { name: "Was sollen Neue mitbringen?" }).blur();
    await expect(page.getByRole("region", { name: "Was sollen Neue mitbringen?" }).getByRole("status")).toHaveText(/Gespeichert/);
  }
});

test("Trainer·innen und buchbare Zeiten pflegen (Ressourcen)", async ({ page }) => {
  await page.goto("/termine");
  await page.getByRole("main").getByRole("link", { name: "Trainer·innen" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Trainer·innen" })).toBeVisible();
  const editor = page.getByRole("main");
  await editor.getByLabel("Neu: Trainer·in").fill("E2E Trainerin");
  await editor.getByRole("button", { name: "Hinzufügen", exact: true }).click();
  await expect(editor.getByText("E2E Trainerin").first()).toBeVisible();
  await expect(editor.getByText("keine Zeiten – nicht buchbar").first()).toBeVisible();
  const block = editor.locator("div", { has: page.getByText("E2E Trainerin", { exact: true }) }).filter({ has: page.getByRole("button", { name: "Zeit hinzufügen" }) }).last();
  await block.getByLabel("Tag").selectOption({ label: "Sa" });
  await block.getByLabel("von").fill("09:00");
  await block.getByLabel("bis").fill("12:00");
  await block.getByRole("button", { name: "Zeit hinzufügen" }).click();
  await expect(editor.getByText("Sa 09:00–12:00").first()).toBeVisible();
});
