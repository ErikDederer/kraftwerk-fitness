import { expect, test } from "@playwright/test";

test("Einstellungen: Öffnungszeiten eintragen, Fehler verständlich, geschlossene Tage pflegen", async ({ page }) => {
  await page.goto("/einstellungen#oeffnungszeiten");
  const card = page.locator("#oeffnungszeiten");
  await expect(card.getByRole("heading", { name: "Öffnungszeiten & Feiertage" })).toBeVisible();
  try {
    // Fehler in einem Satz mit Lösung
    await card.getByLabel("Montag").fill("vormittags");
    await card.getByRole("button", { name: "Öffnungszeiten speichern" }).click();
    await expect(page.getByText(/Montag: „vormittags“ verstehe ich nicht\. Schreib zum Beispiel 9-18/)).toBeVisible();

    for (const day of ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"]) await card.getByLabel(day).fill("0-24");
    await card.getByLabel("Bundesland").selectOption({ label: "Hamburg" });
    await card.getByRole("button", { name: "Öffnungszeiten speichern" }).click();
    await expect(page.getByText("Öffnungszeiten gespeichert.")).toBeVisible();
    await expect(card.getByText(/So sagt es die Assistentin: Stand jetzt: geöffnet bis 23:59 Uhr\./)).toBeVisible();

    await card.getByLabel("Erster Tag").fill("2031-08-04");
    await card.getByLabel("Letzter Tag").fill("2031-08-17");
    await card.getByLabel("Anlass").fill("Sommerpause");
    await card.getByRole("button", { name: "Eintragen" }).click();
    const list = card.getByRole("list", { name: "Geschlossene Tage" });
    await expect(list.getByText("04.08.2031 bis 17.08.2031")).toBeVisible();
    await page.setViewportSize({ width: 375, height: 812 });
    await card.scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.setViewportSize({ width: 1280, height: 900 });

    await page.reload();
    await expect(card.getByLabel("Montag")).toHaveValue("00:00-23:59");
    await expect(card.getByLabel("Bundesland")).toHaveValue("HH");
  } finally {
    // aufräumen: Zeiten leeren, Schließtag entfernen
    await page.goto("/einstellungen#oeffnungszeiten");
    const remove = card.getByRole("button", { name: /Sommerpause .* entfernen/ });
    if (await remove.count()) {
      await remove.click();
      await expect(card.getByText("Noch nichts eingetragen.")).toBeVisible();
    }
    for (const day of ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"]) await card.getByLabel(day).fill("");
    await card.getByLabel("Bundesland").selectOption({ value: "" });
    await card.getByRole("button", { name: "Öffnungszeiten speichern" }).click();
    await expect(page.getByText("Öffnungszeiten gespeichert.").first()).toBeVisible();
  }
});
