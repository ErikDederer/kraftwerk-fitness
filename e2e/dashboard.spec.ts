import { expect, test } from "@playwright/test";

test("Dashboard: Kennzahlen, Ersparnis mit einstellbaren Annahmen, Präsentationsmodus", async ({ page }) => {
  await page.goto("/uebersicht");
  await expect(page.getByText("Von der KI gelöst")).toBeVisible();
  await expect(page.getByText("Antwortzeit (Median)")).toBeVisible();
  await expect(page.getByRole("heading", { name: /WhatsApp-Ersparnis/ })).toBeVisible();
  await expect(page.getByText("Budget verbraucht")).toBeVisible();

  await page.getByLabel("Minuten je Antwort").fill("4");
  await page.getByRole("button", { name: "Annahmen speichern" }).click();
  await expect(page.getByText("Annahme: 4 Minuten je Antwort")).toBeVisible();

  await page.getByRole("link", { name: /Präsentationsmodus \(Namen ausblenden\)/ }).click();
  await expect(page).toHaveURL(/praesentation=1/);
  await expect(page.getByText("Kontakt A").first()).toBeVisible();
  await expect(page.getByText("Sophie Krüger")).toHaveCount(0);
  await expect(page.getByLabel("Minuten je Antwort")).toHaveCount(0);
});
