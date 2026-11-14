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

  // Präsentationsmodus: gilt für die ganze App – Namen und Kontaktdaten sind überall ausgeblendet
  await page.getByRole("button", { name: /Präsentationsmodus \(Namen ausblenden\)/ }).click();
  await expect(page.getByRole("button", { name: "Präsentationsmodus beenden" })).toBeVisible();
  try {
    await expect(page.getByText(/Kontakt [A-Z]{2}/).first()).toBeVisible();
    await expect(page.getByText("Sophie Krüger")).toHaveCount(0);
    await expect(page.getByLabel("Minuten je Antwort")).toHaveCount(0);
    for (const path of ["/gespraeche", "/kontakte", "/termine"]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
      // im Kalender steht je nach Wochentag gerade niemand – dort zählt nur, dass kein echter Name erscheint
      if (path !== "/termine") await expect(page.getByText(/Kontakt [A-Z]{2}/).first()).toBeVisible();
      for (const name of ["Sophie Krüger", "Emma Hartmann", "Jonas Weber"]) await expect(page.getByText(name)).toHaveCount(0);
      await expect(page.getByText(/\+49\s?\d{2,}/)).toHaveCount(0);
    }
    // im geöffneten Gespräch: Name auch im Nachrichtentext und in der Kundenkarte ausgeblendet
    await page.goto("/gespraeche");
    await page.getByRole("list", { name: "Gespräche" }).getByRole("link").first().click();
    await page.waitForURL(/c=/);
    await expect(page.getByRole("region", { name: "Gesprächsverlauf" }).getByRole("heading", { level: 2 })).toHaveText(/Kontakt [A-Z]{2}/);
    for (const name of ["Sophie", "Emma", "Krüger", "Hartmann"]) await expect(page.getByRole("region", { name: "Gesprächsverlauf" }).getByText(name)).toHaveCount(0);
  } finally {
    await page.goto("/start");
    await page.getByRole("button", { name: "Präsentationsmodus beenden" }).click();
    await expect(page.getByRole("button", { name: /Präsentationsmodus \(Namen ausblenden\)/ })).toBeVisible();
  }
});
