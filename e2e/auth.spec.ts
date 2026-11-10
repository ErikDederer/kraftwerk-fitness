import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { login, OWNER } from "./helpers";

test("ohne Anmeldung wird zum Login umgeleitet", async ({ page }) => {
  await page.goto("/gespraeche");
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
  await page.goto("/start");
  await expect(page).toHaveURL(/\/login/);
});

test("Kette: Inhaber·in wechselt das Studio und sieht nur dessen Daten", async ({ page }) => {
  await login(page);
  // Liste ist virtualisiert: gezielt über die Suche prüfen statt auf das DOM der ganzen Liste
  await page.goto("/gespraeche?q=Lea");
  await expect(page.getByText("Lea Schneider").first()).toBeVisible();
  await page.getByLabel("Betrieb", { exact: true }).first().selectOption({ label: "Demo-Studio Süd" });
  await expect(page.getByRole("heading", { level: 1, name: "Start" })).toBeVisible();
  await page.goto("/gespraeche?q=Lea");
  await expect(page.getByText("Keine Gespräche gefunden.")).toBeVisible();
  await page.goto("/gespraeche?q=Mara");
  await expect(page.getByText("Mara Vogt").first()).toBeVisible();
  await page.getByLabel("Betrieb", { exact: true }).first().selectOption({ label: "Demo-Studio Nord" });
  await expect(page.getByRole("heading", { level: 1, name: "Start" })).toBeVisible();
});

test("Team eines Studios sieht keine Daten eines anderen Studios", async ({ page }) => {
  await login(page, "team@studio-sued.test");
  await page.goto("/gespraeche");
  await expect(page.getByText("Mara Vogt").first()).toBeVisible();
  await expect(page.getByText("Lea Schneider")).toHaveCount(0);
  await expect(page.getByLabel("Betrieb", { exact: true })).toHaveCount(0);
});

test("Self-Service: registrieren, Studio anlegen, Inbox einrichten, Wissen eintragen", async ({ page }) => {
  const email = `neu-${Date.now()}@studio-e2e.test`;
  await page.goto("/registrieren");
  await page.locator("[data-branch=fitness]").click();
  await page.getByRole("button", { name: "Weiter als Fitnessstudio" }).click();
  await page.getByLabel("E-Mail").fill(email);
  await page.getByLabel(/Passwort/).fill("e2e-passwort-sicher-123");
  await page.getByLabel(/AGB/).check();
  await page.getByRole("button", { name: "Konto anlegen" }).click();
  await expect(page).toHaveURL(/\/onboarding/);

  await page.getByLabel("Name des Betriebs").fill("E2E Studio Mitte");
  await page.getByLabel("Dein Name").fill("Pat Tester");
  await page.getByText("Start · 249 €/Monat").click();
  await page.getByRole("button", { name: "Betrieb anlegen" }).click();
  await expect(page.getByRole("heading", { name: "Einrichtung – E2E Studio Mitte" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Kanäle verbinden" })).toBeVisible();

  // Team-Inbox wurde beim Anlegen automatisch eingerichtet – ein Knopf je Kanal
  const wa = page.getByRole("list", { name: "Kanäle" }).getByRole("listitem", { name: "WhatsApp" });
  await wa.getByRole("button", { name: "Verbinden" }).click();
  await expect(wa.getByText("Verbunden", { exact: true })).toBeVisible();

  await expect(page.getByText("Schritt 2 von 4")).toBeVisible();
  await page.getByRole("link", { name: "Weiter", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Über dein Studio" })).toBeVisible();
  const editor = page.getByRole("textbox", { name: "Wann hast du geöffnet?" });
  await expect(editor).toHaveAttribute("placeholder", /Beispiel:/);
  await editor.fill("Mo–Fr 7–22 Uhr (E2E)");
  await expect(page.getByRole("status").filter({ hasText: "Gespeichert" }).first()).toBeVisible();

  // Jederzeit unterbrechbar: „Später weitermachen“ führt zu Start mit Checkliste
  await page.getByRole("link", { name: "Später weitermachen" }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Start" })).toBeVisible();
  const open = page.getByRole("region", { name: "Noch offen" });
  await expect(open.getByText(/von 4 erledigt/)).toBeVisible();
  await expect(open.getByRole("link", { name: "Abo abschließen" })).toBeVisible();
  await expect(open.getByText("Einen Kanal verbinden")).toBeVisible();

  await page.goto("/onboarding?schritt=testchat");
  await expect(page.getByText("Schritt 4 von 4")).toBeVisible();
  await page.getByRole("button", { name: "Fertig – zu Start" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Start" })).toBeVisible();
});

test("Angemeldet ohne Studio → Einrichtung", async ({ page }) => {
  const email = `ohne-${Date.now()}@studio-e2e.test`;
  await page.goto("/registrieren");
  await page.locator("[data-branch=fitness]").click();
  await page.getByRole("button", { name: "Weiter als Fitnessstudio" }).click();
  await page.getByLabel("E-Mail").fill(email);
  await page.getByLabel(/Passwort/).fill("e2e-passwort-sicher-123");
  await page.getByLabel(/AGB/).check();
  await page.getByRole("button", { name: "Konto anlegen" }).click();
  await expect(page).toHaveURL(/\/onboarding/);
  await page.goto("/gespraeche");
  await expect(page).toHaveURL(/\/onboarding/);
});

test("Landingpage ist öffentlich und zeigt die Tarife aus der Datenbank", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Die KI-Rezeption für dein Fitnessstudio" })).toBeVisible();
  await expect(page.getByText("249 €").first()).toBeVisible();
  await expect(page.getByText("449 €").first()).toBeVisible();
  await expect(page.getByText(/Ketten: jeder weitere Betrieb −20 %/).first()).toBeVisible();
  await page.getByRole("link", { name: "Impressum" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Impressum" })).toBeVisible();
});

test("Landingpage: Barrierefreiheit (axe, WCAG A/AA)", async ({ page }) => {
  await page.goto("/");
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  const serious = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(serious.map((v) => v.id)).toEqual([]);
});

test("Registrierung: alle Branchen als Kacheln mit Suche; ?branche=hotel startet mit Hotel", async ({ page }) => {
  await page.goto("/registrieren");
  await expect(page.getByRole("heading", { name: "Was für ein Betrieb bist du?" })).toBeVisible();
  await expect(page.locator("[data-branch]")).toHaveCount(30);
  await page.getByLabel("Branche suchen").fill("zimmer");
  await expect(page.locator("[data-branch=hotel]")).toBeVisible();
  await expect(page.locator("[data-branch=friseur]")).toHaveCount(0);

  await page.goto("/registrieren?branche=hotel");
  await expect(page.getByTestId("chosen-branch")).toContainText("Hotel");
  await expect(page.getByRole("heading", { name: "Konto anlegen" })).toBeVisible();
  await page.getByRole("button", { name: "Ändern" }).click();
  await expect(page.locator("[data-branch=hotel] input")).toBeChecked();
});
