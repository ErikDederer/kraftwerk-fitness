import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const MAILPIT = process.env.E2E_MAILPIT_URL ?? "http://127.0.0.1:54324";

/** Alle Links mit token_hash aus dem lokalen Postfach an diese Adresse (neueste zuerst). */
async function links(request: APIRequestContext, to: string, type: string): Promise<string[]> {
  const res = await request.get(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`);
  if (!res.ok()) return [];
  const { messages } = (await res.json()) as { messages: { ID: string }[] };
  const out: string[] = [];
  for (const m of messages) {
    const msg = (await (await request.get(`${MAILPIT}/api/v1/message/${m.ID}`)).json()) as { HTML: string };
    const href = new RegExp(`href="([^"]+type=${type}[^"]*)"`).exec(msg.HTML)?.[1];
    if (href) out.push(href.replaceAll("&amp;", "&"));
  }
  return out;
}

async function registerWithBusiness(page: Page, email: string, password: string, businessName: string) {
  await page.goto("/registrieren");
  await page.locator("[data-branch=fitness]").click();
  await page.getByRole("button", { name: "Weiter als Fitnessstudio" }).click();
  await page.getByLabel("E-Mail").fill(email);
  await page.getByLabel(/Passwort/).fill(password);
  await page.getByLabel(/Unternehmer/).check();
  await page.getByLabel(/AGB/).check();
  await page.getByRole("button", { name: "Konto anlegen" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 20_000 });
  await page.getByLabel("Name des Betriebs").fill(businessName);
  await page.getByLabel("Dein Name").fill("Pat Konto");
  await page.getByText("Start · 249 €/Monat").click();
  await page.getByRole("button", { name: "Betrieb anlegen" }).click();
  await expect(page.getByRole("heading", { name: `Einrichtung – ${businessName}` })).toBeVisible({ timeout: 20_000 });
}

test.describe("ohne Anmeldung", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("Konto: Passwort und E-Mail ändern (beide Adressen bestätigen), Export, Löschung beauftragen und zurücknehmen", async ({ page, request }) => {
    test.setTimeout(180_000);
    const stamp = Date.now();
    const email = `konto-${stamp}@beispiel-e2e.example`;
    const newEmail = `konto-neu-${stamp}@beispiel-e2e.example`;
    const businessName = `E2E Konto ${stamp}`;
    await registerWithBusiness(page, email, "e2e-erstes-passwort-1", businessName);

    await page.goto("/einstellungen#konto");
    const konto = page.locator("#konto");
    // Passwort: falsches aktuelles → Hinweis; richtig → geändert
    await konto.getByLabel("Aktuelles Passwort").first().fill("falsch-falsch-falsch");
    await konto.getByLabel("Neues Passwort", { exact: true }).fill("e2e-zweites-passwort-2");
    await konto.getByLabel("Neues Passwort wiederholen").fill("e2e-zweites-passwort-2");
    await konto.getByRole("button", { name: "Passwort ändern" }).click();
    await expect(konto.getByText("Das aktuelle Passwort stimmt nicht.")).toBeVisible();
    await konto.getByLabel("Aktuelles Passwort").first().fill("e2e-erstes-passwort-1");
    await konto.getByLabel("Neues Passwort", { exact: true }).fill("e2e-zweites-passwort-2");
    await konto.getByLabel("Neues Passwort wiederholen").fill("e2e-zweites-passwort-2");
    await konto.getByRole("button", { name: "Passwort ändern" }).click();
    await expect(konto.getByText("Passwort geändert. Andere Geräte sind abgemeldet.")).toBeVisible();

    // E-Mail: Link an beide Adressen; erst mit beiden gilt die neue
    await konto.getByLabel("Neue E-Mail-Adresse").fill(newEmail);
    await konto.locator("#mail-current").fill("e2e-zweites-passwort-2");
    await konto.getByRole("button", { name: "Links schicken" }).click();
    await expect(konto.getByText(/an die bisherige und an die neue Adresse je einen Link/)).toBeVisible();
    let oldLinks: string[] = [];
    let newLinks: string[] = [];
    await expect.poll(async () => (oldLinks = await links(request, email, "email_change")).length, { timeout: 15_000 }).toBeGreaterThan(0);
    await expect.poll(async () => (newLinks = await links(request, newEmail, "email_change")).length, { timeout: 15_000 }).toBeGreaterThan(0);
    await page.goto(oldLinks[0]);
    await page.getByRole("button", { name: "E-Mail-Adresse bestätigen" }).click();
    await expect(page.getByText("Öffne jetzt noch den Link in der E-Mail an die andere Adresse", { exact: false })).toBeVisible();
    await page.goto(newLinks[0]);
    await page.getByRole("button", { name: "E-Mail-Adresse bestätigen" }).click();
    await expect(page).toHaveURL(/\/einstellungen\?konto=email-geaendert/);
    await expect(page.getByText("Deine neue E-Mail-Adresse ist bestätigt")).toBeVisible();
    await expect(page.locator("#konto").getByText(newEmail)).toBeVisible();

    // Export: ZIP herunterladen
    const exportRes = await page.request.get("/api/export");
    expect(exportRes.status()).toBe(200);
    expect(exportRes.headers()["content-type"]).toBe("application/zip");
    expect((await exportRes.body()).subarray(0, 2).toString()).toBe("PK");

    // Löschung (Tab „Daten“): falscher Name → Hinweis; richtig → beauftragt; zurücknehmen
    await page.getByRole("tab", { name: "Daten" }).click();
    const daten = page.locator("#daten");
    await daten.getByLabel(/Namen des Betriebs eingeben/).fill("Irgendwas");
    await daten.getByLabel("Dein Passwort").fill("e2e-zweites-passwort-2");
    await daten.getByRole("button", { name: "Betrieb löschen" }).click();
    await expect(daten.getByText("Der Name stimmt nicht.", { exact: false })).toBeVisible();
    await daten.getByLabel(/Namen des Betriebs eingeben/).fill(businessName);
    await daten.getByLabel("Dein Passwort").fill("e2e-zweites-passwort-2");
    await daten.getByRole("button", { name: "Betrieb löschen" }).click();
    await expect(daten.getByText(/Die Löschung ist beauftragt/).first()).toBeVisible();
    await page.goto("/einstellungen#daten");
    await page.locator("#daten").getByRole("button", { name: "Löschung zurücknehmen" }).click();
    await expect(page.locator("#daten").getByText("Die Löschung ist zurückgenommen.")).toBeVisible();

    // Anmeldung mit neuer Adresse und neuem Passwort
    await page.context().clearCookies();
    await page.goto("/login");
    await page.getByLabel("E-Mail").fill(newEmail);
    await page.getByLabel("Passwort").fill("e2e-zweites-passwort-2");
    await page.getByRole("button", { name: "Anmelden" }).click();
    await expect(page).toHaveURL(/\/(start|onboarding)/, { timeout: 15_000 });
  });
});

test("Angemeldet ohne Link aus der E-Mail: /passwort/neu führt zur Anfrage", async ({ page }) => {
  await page.goto("/passwort/neu");
  await expect(page).toHaveURL(/\/passwort-vergessen\?grund=abgelaufen/);
});
