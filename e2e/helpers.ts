import { expect, type Page } from "@playwright/test";

export const OWNER = { email: "inhaberin@kraftwerk.test", name: "Jana Brandt" };
export const STAFF = { email: "team@kraftwerk.test", name: "Tobias Lang" };
export const PASSWORD = process.env.SEED_STAFF_PASSWORD ?? "kraftwerk-demo-2026";

export async function login(page: Page, email = OWNER.email) {
  await page.goto("/login");
  await page.getByLabel("E-Mail").fill(email);
  await page.getByLabel("Passwort").fill(PASSWORD);
  await page.getByRole("button", { name: "Anmelden" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Übersicht" })).toBeVisible();
}
