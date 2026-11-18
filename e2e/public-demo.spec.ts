import { expect, test } from "@playwright/test";
import { newTestConversation, simSay } from "./helpers";

/**
 * Öffentliche Demo – läuft nur gegen einen Server mit PUBLIC_DEMO=true:
 *   E2E_PUBLIC_DEMO=1 E2E_PORT=3197 E2E_COMMAND="PUBLIC_DEMO=true pnpm exec next dev --port 3197" pnpm exec playwright test e2e/public-demo.spec.ts --project=desktop --no-deps
 */
test.skip(!process.env.E2E_PUBLIC_DEMO, "nur mit E2E_PUBLIC_DEMO=1 gegen einen Server mit PUBLIC_DEMO=true");
test.use({ storageState: { cookies: [], origins: [] } });

test("Demo ansehen: ein Klick ohne Passwort, riskante Aktionen gesperrt, nicht indexiert", async ({ page, request }) => {
  test.setTimeout(120_000);
  const robots = await request.get("/robots.txt");
  expect(await robots.text()).toMatch(/^Disallow: \/$/m);
  expect((await request.get("/login")).headers()["x-robots-tag"]).toBe("noindex, nofollow");

  await page.goto("/");
  await page.getByRole("button", { name: "Demo ansehen" }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Start" })).toBeVisible({ timeout: 60_000 });

  // Einladung: gesperrt mit einem verständlichen Satz
  await page.goto("/einstellungen#team");
  const team = page.locator("#team");
  await team.getByLabel("E-Mail", { exact: true }).fill("jemand@example.test");
  await team.getByRole("button", { name: "Einladen" }).click();
  await expect(page.getByText(/in der öffentlichen Demo ausgeschaltet/).first()).toBeVisible();

  // Zwei-Faktor-Anmeldung: gesperrt (sonst sperrt ein Besucher alle anderen aus)
  await page.locator("#sicherheit").getByRole("button", { name: "Zwei-Faktor-Anmeldung einrichten" }).click();
  await expect(page.getByText(/in der öffentlichen Demo ausgeschaltet/).first()).toBeVisible();

  // Konto und Daten: Passwort, E-Mail, Export und Löschung gesperrt
  await page.goto("/einstellungen#konto");
  await expect(page.locator("#konto").getByText(/in der öffentlichen Demo ausgeschaltet/)).toBeVisible();
  await expect(page.locator("#konto").getByRole("button", { name: "Passwort ändern" })).toHaveCount(0);
  await page.getByRole("tab", { name: "Daten" }).click();
  await expect(page.locator("#daten").getByText(/in der öffentlichen Demo ausgeschaltet/)).toBeVisible();
  await expect(page.locator("#daten").getByRole("button", { name: "Betrieb löschen" })).toHaveCount(0);
  expect((await page.request.get("/api/export")).status()).toBe(403);

  // Der Kern der Demo funktioniert: Testchat antwortet
  const { sim } = await newTestConversation(page);
  await simSay(page, "Wann habt ihr geöffnet?");
  await expect(sim.getByText(/Kann ich dir sonst noch helfen\?/).first()).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press("Escape");

  // Registrierung: kein eigenes Konto in der öffentlichen Demo
  await page.getByRole("button", { name: "Abmelden" }).first().click();
  await page.goto("/registrieren");
  await expect(page.getByText(/In der öffentlichen Demo legst du kein eigenes Konto an/)).toBeVisible();
  await page.goto("/login");
  await expect(page.getByRole("button", { name: "Demo ansehen" })).toBeVisible();

  // Passwort vergessen: kein Link auf der Anmeldeseite, kein Formular, keine E-Mail
  await expect(page.getByRole("link", { name: "Passwort vergessen?" })).toHaveCount(0);
  await page.goto("/passwort-vergessen");
  await expect(page.getByText(/in der öffentlichen Demo ausgeschaltet/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Link schicken" })).toHaveCount(0);
  await page.goto("/passwort/neu");
  await expect(page).toHaveURL(/\/login/);
});
