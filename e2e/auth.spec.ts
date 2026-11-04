import { expect, test } from "@playwright/test";
import { login, OWNER } from "./helpers";

test("ohne Anmeldung wird zum Login umgeleitet", async ({ page }) => {
  await page.goto("/nachrichten");
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByText("Demo · Keine echten Nachrichten, Verträge oder Zahlungen")).toBeVisible();
});

test("falsches Passwort zeigt neutrale Fehlermeldung", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("E-Mail").fill(OWNER.email);
  await page.getByLabel("Passwort").fill("falsches-passwort-123");
  await page.getByRole("button", { name: "Anmelden" }).click();
  await expect(page.getByText("Anmeldung fehlgeschlagen. Bitte Zugangsdaten prüfen.")).toBeVisible();
});

test("Anmeldung und Abmeldung", async ({ page }) => {
  await login(page);
  await expect(page.getByText(OWNER.name).first()).toBeVisible();
  await page.getByRole("button", { name: "Abmelden" }).first().click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/");
  await expect(page).toHaveURL(/\/login/);
});

test("Kette: Inhaber·in wechselt das Studio und sieht nur dessen Daten", async ({ page }) => {
  await login(page);
  await page.goto("/nachrichten");
  await expect(page.getByText("Lea Schneider").first()).toBeVisible();
  await page.getByLabel("Studio").first().selectOption({ label: "Demo-Studio Süd" });
  await expect(page.getByRole("heading", { level: 1, name: "Übersicht" })).toBeVisible();
  await page.goto("/nachrichten");
  await expect(page.getByText("Mara Vogt").first()).toBeVisible();
  await expect(page.getByText("Lea Schneider")).toHaveCount(0);
  await page.getByLabel("Studio").first().selectOption({ label: "Demo-Studio Nord" });
  await expect(page.getByRole("heading", { level: 1, name: "Übersicht" })).toBeVisible();
});

test("Team eines Studios sieht keine Daten eines anderen Studios", async ({ page }) => {
  await login(page, "team@studio-sued.test");
  await page.goto("/nachrichten");
  await expect(page.getByText("Mara Vogt").first()).toBeVisible();
  await expect(page.getByText("Lea Schneider")).toHaveCount(0);
  await expect(page.getByLabel("Studio")).toHaveCount(0);
});
