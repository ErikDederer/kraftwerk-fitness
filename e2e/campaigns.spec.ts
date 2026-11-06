import { expect, test } from "@playwright/test";

test("Kunden zurückholen: Import, Text, Tempo, Vorschau mit Kosten, Start – Quartalssperre", async ({ page }) => {
  await page.goto("/zurueckholen");
  await expect(page.getByRole("heading", { level: 1, name: "Mitglieder zurückholen" })).toBeVisible();
  const wizard = page.getByRole("region", { name: "Neue Aktion" });

  // Schritt 1: Liste aus Excel importieren (fiktive Daten) – der Import ist Teil des Schritts
  await wizard.getByText("Eine Liste aus Excel").click();
  const csv = "Name;Telefon;Einwilligung;Letzter Besuch\nPia Import;0170 5550001;ja;01.01.2026\nRon Import;0170 5550002;nein;01.01.2026\nKaputt;12;ja;\n";
  await wizard.getByLabel("Excel- oder CSV-Datei").setInputFiles({ name: "kontakte.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await wizard.getByLabel(/Ich bestätige/).check();
  await wizard.getByRole("button", { name: "Importieren" }).click();
  await expect(wizard.getByText(/Neu: 2 · Aktualisiert: 0 · Einwilligung gespeichert: 1/)).toBeVisible();
  await expect(wizard.getByText("Zeile 4: Telefonnummer ungültig")).toBeVisible();

  // Wen? → Mitglieder, die seit 60 Tagen nicht da waren (Seed: 3 mit Einwilligung + Pia aus dem Import)
  await wizard.getByText("Mitglieder, die länger nicht da waren").click();
  await wizard.getByRole("button", { name: "Weiter" }).click();

  // Text: freigegebene Vorlage ist vorausgewählt
  await expect(wizard.getByText(/wir vermissen dich|Anna/).first()).toBeVisible();
  await wizard.getByRole("button", { name: "Weiter" }).click();

  // Tempo
  await wizard.getByText("25 pro Tag").click();
  await wizard.getByRole("button", { name: "Weiter" }).click();

  // Vorschau mit Anzahl und Kosten (4 × 0,1131 €)
  await expect(wizard.getByText("Bekommen eine Nachricht")).toBeVisible();
  await expect(wizard.getByText("0,45 €")).toBeVisible();
  await expect(wizard.getByText(/2 ohne Einwilligung/)).toBeVisible();
  await wizard.getByRole("button", { name: "Starten" }).click();
  await expect(page.getByText(/Gestartet – 4 Personen vorgemerkt, heute 4 gesendet/)).toBeVisible();
  await expect(page.getByText(/fertig · 4 von 4 gesendet · 25 pro Tag/)).toBeVisible();

  // Zweiter Versuch im selben Quartal: niemand wird erneut angeschrieben
  await wizard.getByRole("button", { name: "Weiter" }).click();
  await wizard.getByRole("button", { name: "Weiter" }).click();
  await wizard.getByRole("button", { name: "Weiter" }).click();
  await expect(wizard.getByText("Gerade bekommt niemand eine Nachricht", { exact: false })).toBeVisible();
  await expect(wizard.getByText(/4 Personen wurden schon in diesem Quartal angeschrieben – nächste Möglichkeit ab 1\. (Januar|April|Juli|Oktober) \d{4}/)).toBeVisible();
  await expect(wizard.getByRole("button", { name: "Starten" })).toBeDisabled();

  // Im Gespräch: Absender „Kampagne“, Status „Wartet auf Antwort“ (nicht „KI“ / „Abgeschlossen“)
  await page.goto("/gespraeche?q=Pia%20Import");
  const item = page.getByRole("link", { name: /Pia Import/ }).first();
  await expect(item.getByText(/^Kampagne:/)).toBeVisible();
  await expect(item.getByText("Wartet auf Antwort")).toBeVisible();
  await item.click();
  await expect(page.getByRole("list", { name: "Nachrichtenverlauf" }).getByText("Kampagne", { exact: true })).toBeVisible();
});
