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
  await expect(page.getByText(/Instagram, Messenger und Website-Chat: kostenlos/)).toBeVisible();
  // Ersparnis und eigene Werbekosten klar getrennt, plus Monatshochrechnung
  const savingsCard = page.getByRole("region", { name: /Ersparnis seit/ });
  await expect(savingsCard.getByRole("heading", { name: "Gespart" })).toBeVisible();
  await expect(savingsCard.getByRole("heading", { name: "Deine Werbekosten" })).toBeVisible();
  await expect(savingsCard.getByText("Ausgegeben, nicht gespart", { exact: false })).toBeVisible();
  await expect(savingsCard.getByText(/Hochgerechnet auf den Monat: [\d.,]+\s€/)).toBeVisible();
  await expect(page.getByRole("link", { name: /Ersparnis.*hochgerechnet .* im Monat/ })).toBeVisible();
  await expect(page.getByText("Budget verbraucht")).toBeVisible();

  await page.getByText("So rechnen wir").click();
  await page.getByLabel("Minuten je Antwort").fill("4");
  await page.getByRole("button", { name: "Annahmen speichern" }).click();
  await expect(page.getByText(/Arbeitszeit: 4 Minuten je Antwort/)).toBeVisible();

  // Kostenvergleich: Vergleichswert eintragen → Ersparnis gegenüber dem Tarif; günstiger → ehrlich als Mehrkosten
  const compare = page.getByRole("region", { name: "Bisherige Lösung vs. Tresen AI" });
  await compare.getByLabel("Bisherige Kosten im Monat (€)").fill("520");
  await compare.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByText("Vergleichswert gespeichert.")).toBeVisible();
  await expect(compare.getByText("Du sparst")).toBeVisible();
  await expect(compare.getByText("520 €")).toBeVisible();
  await compare.getByText("Vergleichswert ändern").click();
  await compare.getByLabel("Bisherige Kosten im Monat (€)").fill("100");
  await compare.getByRole("button", { name: "Speichern" }).click();
  await expect(compare.getByText("Mehrkosten")).toBeVisible();
  await compare.getByLabel("Bisherige Kosten im Monat (€)").fill("");
  await compare.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByText("Vergleich entfernt.")).toBeVisible();
  await expect(compare.getByText(/Trag ein, was dich Erreichbarkeit bisher im Monat kostet/)).toBeVisible();

  await page.getByRole("link", { name: /Präsentationsmodus \(Namen ausblenden\)/ }).click();
  await expect(page).toHaveURL(/praesentation=1/);
  await expect(page.getByText("Kontakt A").first()).toBeVisible();
  await expect(page.getByText("Sophie Krüger")).toHaveCount(0);
  await expect(page.getByLabel("Minuten je Antwort")).toHaveCount(0);
});
