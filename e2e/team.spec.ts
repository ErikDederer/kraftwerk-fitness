import { expect, test } from "@playwright/test";

test("Team: einladen, Einladung annehmen (Passwort festlegen), entfernen", async ({ page, browser }) => {
  const email = `e2e-team-${Date.now()}@tresen.invalid`;
  await page.goto("/einstellungen#team");
  const team = page.locator("#team");
  await expect(team.getByText(/richten wir dir/)).toHaveCount(0);

  await team.getByLabel("E-Mail").fill(email);
  await team.getByLabel("Admin").check();
  await team.getByRole("button", { name: "Einladen" }).click();
  await expect(team.getByText("Demo: Es wird keine E-Mail verschickt.", { exact: false })).toBeVisible();
  const link = (await team.locator("code", { hasText: "/einladung?token=" }).textContent())!.trim();
  await expect(team.getByRole("list", { name: "Offene Einladungen" }).getByText(email)).toBeVisible();

  // Eingeladene Person: ohne Konto, eigener Browser-Kontext
  const guest = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const gp = await guest.newPage();
  await gp.goto(new URL(link).pathname + new URL(link).search);
  await expect(gp.getByRole("heading", { name: /Einladung zu Demo-Studio Nord/ })).toBeVisible();
  await expect(gp.getByText(`Für ${email} · Rolle: Admin`)).toBeVisible();
  await gp.getByLabel(/Dein Name/).fill("Ina Eingeladen");
  await gp.getByLabel(/Passwort festlegen/).fill("ein-sicheres-passwort-123");
  await gp.getByRole("button", { name: "Einladung annehmen" }).click();
  await gp.waitForURL(/\/start/);
  await expect(gp.getByText("Demo-Studio Nord").first()).toBeVisible();
  // Link ist danach verbraucht
  await gp.goto(new URL(link).pathname + new URL(link).search);
  await expect(gp.getByText(/bereits angenommen/)).toBeVisible();
  await guest.close();

  // Inhaberin sieht das neue Mitglied und entfernt es
  await page.reload();
  const members = page.getByRole("list", { name: "Teammitglieder" });
  await expect(members.getByText("Ina Eingeladen")).toBeVisible();
  await members.getByRole("button", { name: "Ina Eingeladen entfernen" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Entfernen" }).click();
  await expect(page.getByText("Ina Eingeladen entfernt.")).toBeVisible();
  await expect(members.getByText("Ina Eingeladen")).toHaveCount(0);
});
