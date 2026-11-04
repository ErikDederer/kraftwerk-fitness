import { expect, test } from "@playwright/test";

test("Dashboard: Kennzahlen, Ersparnis mit einstellbaren Annahmen, Präsentationsmodus", async ({ page }) => {
  await page.goto("/start");
  await expect(page.getByText("Braucht deine Aufmerksamkeit")).toBeVisible();
  await expect(page.getByRole("link", { name: /wartet auf eine Antwort/ }).first()).toBeVisible();
  await page.getByText("Mehr Details").click();
  await expect(page.getByText("Von der KI gelöst")).toBeVisible();
  await expect(page.getByText("Antwortzeit (Median)")).toBeVisible();
  await expect(page.getByRole("heading", { name: /Ersparnis seit/ })).toBeVisible();
  await expect(page.getByText(/WhatsApp-Gespräche von Kund·innen begonnen/)).toBeVisible();
  await expect(page.getByText(/Instagram, Messenger und Website-Chat – kostenlos/)).toBeVisible();
  await expect(page.getByText("Budget verbraucht")).toBeVisible();

  await page.getByText("So rechnen wir").click();
  await page.getByLabel("Minuten je Antwort").fill("4");
  await page.getByRole("button", { name: "Annahmen speichern" }).click();
  await expect(page.getByText(/Arbeitszeit: 4 Minuten je Antwort/)).toBeVisible();

  await page.getByRole("link", { name: /Präsentationsmodus \(Namen ausblenden\)/ }).click();
  await expect(page).toHaveURL(/praesentation=1/);
  await expect(page.getByText("Kontakt A").first()).toBeVisible();
  await expect(page.getByText("Sophie Krüger")).toHaveCount(0);
  await expect(page.getByLabel("Minuten je Antwort")).toHaveCount(0);
});
