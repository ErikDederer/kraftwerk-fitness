import { expect, test } from "@playwright/test";
import { newTestConversation, simSay } from "./helpers";

test("Frage aus dem Wissen wird mit KI-Hinweis beantwortet", async ({ page }) => {
  const { sim } = await newTestConversation(page);
  await simSay(page, "Wann habt ihr geöffnet?");
  await expect(sim.getByText(/digitale Assistenz \(KI\)/)).toBeVisible();
  await expect(sim.getByText(/Montag bis Freitag 6:00–23:00 Uhr/)).toBeVisible();
});

test("C: Übergabe an das Team, Übernahme, Antwort und Rückgabe", async ({ page }) => {
  const { thread, sim } = await newTestConversation(page, "Instagram-Formular");
  await simSay(page, "Ich möchte mit einem Mitarbeiter sprechen.");
  await expect(sim.getByText(/gebe dein Anliegen an unser Team weiter/)).toBeVisible();
  await page.keyboard.press("Escape");

  await expect(thread.getByText("Team erforderlich")).toBeVisible();
  await thread.getByRole("button", { name: "Übernehmen" }).click();
  await expect(thread.getByText("Vom Team übernommen").first()).toBeVisible();

  // Die Assistenz schweigt, solange das Team zuständig ist
  await thread.getByRole("button", { name: "Testchat", exact: true }).click();
  await simSay(page, "Was kostet eine Mitgliedschaft?");
  await expect(sim.getByText("Unsere aktuellen Tarife")).toHaveCount(0);
  await page.keyboard.press("Escape");

  await thread.getByLabel("Antwort als Team").fill("Hallo, hier ist Sam vom Team!");
  await thread.getByRole("button", { name: "Antwort senden" }).click();
  await expect(thread.getByText("Hallo, hier ist Sam vom Team!")).toBeVisible();

  await thread.getByRole("button", { name: "Weitere Aktionen" }).click();
  await page.getByRole("menuitem", { name: "An Assistentin zurückgeben" }).click();
  await expect(thread.getByText("KI aktiv")).toBeVisible();
});

test("D: Abmeldung wird einmal bestätigt und in der Kundenkarte angezeigt", async ({ page }) => {
  const { sim } = await newTestConversation(page, "WhatsApp-Link");
  await simSay(page, "Bitte keine weiteren Nachrichten.");
  await expect(sim.getByText(/keine weiteren Nachrichten von uns aus/)).toHaveCount(1);
  await simSay(page, "Bitte keine weiteren Nachrichten.");
  await expect(sim.getByText(/keine weiteren Nachrichten von uns aus/)).toHaveCount(1);
  // Neue eigene Anfrage wird beantwortet
  await simSay(page, "Wann habt ihr geöffnet?");
  await expect(sim.getByText(/Montag bis Freitag/)).toBeVisible();
  await page.keyboard.press("Escape");
  const card = page.getByRole("complementary", { name: "Kundenkarte" });
  await expect(card.getByText("Abgemeldet – keine Erinnerungen")).toBeVisible();
});

test("E: Unbekannte Frage → ehrlicher Hinweis", async ({ page }) => {
  const { sim } = await newTestConversation(page);
  await simSay(page, "Habt ihr eine Sauna mit Meerblick?");
  await expect(sim.getByText(/keine verlässliche Information/)).toBeVisible();
});

test("Gesprächskopf bei 1280 px: voller Name, Status daneben, keine Rückgabe bei abgeschlossenen Gesprächen", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/gespraeche?status=closed");
  await page.getByRole("list", { name: "Gespräche" }).getByRole("link").first().click();
  const thread = page.getByRole("region", { name: "Gesprächsverlauf" });
  const name = thread.getByRole("heading", { level: 2 });
  await expect(name).toBeVisible();
  // Name wird nicht abgeschnitten
  expect(await name.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await expect(thread.getByText("Abgeschlossen").first()).toBeVisible();
  await expect(thread.getByRole("button", { name: "Übernehmen" })).toHaveCount(0);
  const more = thread.getByRole("button", { name: "Weitere Aktionen" });
  if (await more.count()) {
    await more.click();
    await expect(page.getByRole("menuitem", { name: "An Assistentin zurückgeben" })).toHaveCount(0);
    await page.keyboard.press("Escape");
  }
});
