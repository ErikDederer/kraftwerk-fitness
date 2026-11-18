import { expect, test, type APIRequestContext } from "@playwright/test";

// Ohne Anmeldung: wer das Passwort vergessen hat, ist nicht angemeldet
test.use({ storageState: { cookies: [], origins: [] } });

const MAILPIT = process.env.E2E_MAILPIT_URL ?? "http://127.0.0.1:54324";

/** Neuester Link aus dem lokalen Postfach (Mailpit der Supabase-CLI) an diese Adresse. */
async function resetLink(request: APIRequestContext, to: string): Promise<string | null> {
  const res = await request.get(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`);
  if (!res.ok()) return null;
  const { messages } = (await res.json()) as { messages: { ID: string }[] };
  if (!messages.length) return null;
  const msg = (await (await request.get(`${MAILPIT}/api/v1/message/${messages[0].ID}`)).json()) as { HTML: string; Subject: string };
  const href = /href="([^"]+token_hash=[^"]+)"/.exec(msg.HTML)?.[1];
  return href ? href.replaceAll("&amp;", "&") : null;
}

async function mailCount(request: APIRequestContext, to: string): Promise<number> {
  const res = await request.get(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`);
  return res.ok() ? ((await res.json()) as { messages_count: number }).messages_count : -1;
}

test("Passwort vergessen: Link per E-Mail, neues Passwort, altes gilt nicht mehr, Link nur einmal", async ({ page, request, browser }) => {
  test.slow();
  const email = `reset-${Date.now()}@beispiel-e2e.example`;
  const oldPassword = "e2e-altes-passwort-123";
  const newPassword = "e2e-neues-passwort-456";

  // Konto anlegen (Registrierung), danach abmelden
  await page.goto("/registrieren");
  await page.locator("[data-branch=fitness]").click();
  await page.getByRole("button", { name: "Weiter als Fitnessstudio" }).click();
  await page.getByLabel("E-Mail").fill(email);
  await page.getByLabel(/Passwort/).fill(oldPassword);
  await page.getByLabel(/Unternehmer/).check();
  await page.getByLabel(/AGB/).check();
  await page.getByRole("button", { name: "Konto anlegen" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 20_000 });
  await page.context().clearCookies();

  // Anfrage: neutrale Antwort, auch für eine Adresse ohne Konto (und dorthin geht keine Mail)
  await page.goto("/login");
  await page.getByRole("link", { name: "Passwort vergessen?" }).click();
  await expect(page.getByRole("heading", { name: "Passwort vergessen" })).toBeVisible();
  const nobody = `niemand-${Date.now()}@beispiel-e2e.example`;
  await page.getByLabel("E-Mail").fill(nobody);
  await page.getByRole("button", { name: "Link schicken" }).click();
  const neutral = page.getByRole("status");
  await expect(neutral).toContainText("Wenn zu dieser Adresse ein Konto gehört");
  const neutralText = await neutral.textContent();

  await page.goto("/passwort-vergessen");
  await page.getByLabel("E-Mail").fill(email);
  await page.getByRole("button", { name: "Link schicken" }).click();
  await expect(page.getByRole("status")).toHaveText(neutralText ?? "");
  let link: string | null = null;
  await expect.poll(async () => (link = await resetLink(request, email)), { timeout: 15_000 }).not.toBeNull();
  expect(await mailCount(request, nobody)).toBe(0);
  expect(link).toContain("/auth/bestaetigen?token_hash=");

  // Der Link wird erst mit dem Knopf eingelöst – ein bloßer Aufruf (Link-Scanner) verbraucht ihn nicht
  const scanner = await browser.newContext();
  await (await scanner.newPage()).goto(link!);
  await scanner.close();
  await page.goto(link!);
  await page.getByRole("button", { name: "Weiter zum neuen Passwort" }).click();
  await expect(page).toHaveURL(/\/passwort\/neu$/);
  await expect(page.getByText(`Für ${email}.`)).toBeVisible();

  // Prüfungen: zu kurz, nicht gleich
  await page.getByLabel("Neues Passwort", { exact: true }).fill("kurz");
  await page.getByLabel("Neues Passwort wiederholen").fill("kurz");
  await page.getByRole("button", { name: "Passwort speichern" }).click();
  await expect(page.getByText("Das Passwort braucht mindestens 12 Zeichen.")).toBeVisible();
  await page.getByLabel("Neues Passwort", { exact: true }).fill(newPassword);
  await page.getByLabel("Neues Passwort wiederholen").fill(`${newPassword}x`);
  await page.getByRole("button", { name: "Passwort speichern" }).click();
  await expect(page.getByText("Die beiden Passwörter stimmen nicht überein.")).toBeVisible();

  // Nach jeder Prüfung ist das Formular leer (Passwortfelder werden nicht vorbelegt)
  await page.getByLabel("Neues Passwort", { exact: true }).fill(newPassword);
  await page.getByLabel("Neues Passwort wiederholen").fill(newPassword);
  await page.getByRole("button", { name: "Passwort speichern" }).click();
  // Angemeldet; ohne Betrieb geht es in die Einrichtung
  await expect(page).toHaveURL(/\/(start|onboarding)/, { timeout: 15_000 });
  await page.context().clearCookies();

  // Derselbe Link ein zweites Mal: abgelaufen
  await page.goto(link!);
  await page.getByRole("button", { name: "Weiter zum neuen Passwort" }).click();
  await expect(page).toHaveURL(/\/passwort-vergessen\?grund=abgelaufen/);
  await expect(page.getByText("Der Link ist abgelaufen oder wurde schon benutzt.")).toBeVisible();

  // Altes Passwort gilt nicht mehr, das neue schon
  await page.goto("/login");
  await page.getByLabel("E-Mail").fill(email);
  await page.getByLabel("Passwort").fill(oldPassword);
  await page.getByRole("button", { name: "Anmelden" }).click();
  await expect(page.getByText("Anmeldung fehlgeschlagen. Bitte Zugangsdaten prüfen.")).toBeVisible();
  await page.getByLabel("E-Mail").fill(email);
  await page.getByLabel("Passwort").fill(newPassword);
  await page.getByRole("button", { name: "Anmelden" }).click();
  await expect(page).toHaveURL(/\/(start|onboarding)/, { timeout: 15_000 });
});

test("Neues Passwort ohne gültigen Link: zurück zur Anfrage", async ({ page }) => {
  await page.goto("/passwort/neu");
  await expect(page).toHaveURL(/\/passwort-vergessen\?grund=abgelaufen/);
  await page.goto("/auth/bestaetigen?token_hash=falsch-falsch-falsch-falsch&type=recovery");
  await page.getByRole("button", { name: "Weiter zum neuen Passwort" }).click();
  await expect(page).toHaveURL(/\/passwort-vergessen\?grund=abgelaufen/);
  await page.goto("/auth/bestaetigen");
  await expect(page).toHaveURL(/\/passwort-vergessen\?grund=abgelaufen/);
});
