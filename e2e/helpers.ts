import { expect, type Page } from "@playwright/test";

export const OWNER = { email: "inhaberin@kraftwerk.test", name: "Jana Brandt" };
export const STAFF = { email: "team@kraftwerk.test", name: "Tobias Lang" };
export const STORAGE_STATE = "playwright/.auth/owner.json";
export const PASSWORD = process.env.SEED_STAFF_PASSWORD ?? "kraftwerk-demo-2026";

export async function login(page: Page, email = OWNER.email) {
  await page.goto("/login");
  await page.getByLabel("E-Mail").fill(email);
  await page.getByLabel("Passwort").fill(PASSWORD);
  await page.getByRole("button", { name: "Anmelden" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Übersicht" })).toBeVisible();
}

/** Legt über die UI einen fiktiven Testkontakt an und öffnet den Simulator. */
export async function newTestConversation(page: Page, source = "Website") {
  await page.goto("/nachrichten");
  await page.getByRole("button", { name: "Testkontakt" }).click();
  await page.getByRole("menuitem", { name: source }).click();
  await page.waitForURL(/c=/);
  const thread = page.getByRole("region", { name: "Gesprächsverlauf" });
  const contactName = (await thread.getByRole("heading", { level: 2 }).textContent())!.trim();
  await thread.getByRole("button", { name: "Simulator öffnen" }).click();
  const sim = page.getByRole("dialog");
  await expect(sim.getByText("WhatsApp-Simulator")).toBeVisible();
  return { thread, sim, contactName };
}

export async function simSay(page: Page, text: string) {
  const sim = page.getByRole("dialog");
  await sim.getByLabel("Nachricht als Kund·in").fill(text);
  await sim.getByRole("button", { name: "Als Kund·in senden" }).click();
  await expect(sim.getByText(text, { exact: true }).last()).toBeVisible();
  await expect(sim.getByText("wird verarbeitet")).toHaveCount(0);
}
