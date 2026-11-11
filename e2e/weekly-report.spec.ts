import { expect, test } from "@playwright/test";

test("Einstellungen: Wochenbericht ist an und lässt sich abbestellen", async ({ page }) => {
  await page.goto("/einstellungen#verbindungen");
  const toggle = page.getByLabel("Wochenbericht per E-Mail");
  await expect(toggle).toBeChecked();
  try {
    await toggle.click();
    await expect(page.getByText("Wochenbericht abbestellt.")).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("Wochenbericht per E-Mail")).not.toBeChecked();
  } finally {
    const t = page.getByLabel("Wochenbericht per E-Mail");
    if (!(await t.isChecked())) {
      await t.click();
      await expect(page.getByText("Du bekommst montags den Wochenbericht.")).toBeVisible();
    }
  }
});
