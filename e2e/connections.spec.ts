import { expect, test } from "@playwright/test";

test("Einstellungen → Verbindungen: Zustand je Anbindung in einem Satz, auch bei 375 px", async ({ page }) => {
  await page.goto("/einstellungen#verbindungen");
  const card = page.locator("#verbindungen");
  await expect(card.getByRole("heading", { name: "Verbindungen" })).toBeVisible();
  const list = card.getByRole("list", { name: "Verbindungen" });
  // Demo: kein Sprachmodell, keine Zahlungen – ehrlich benannt statt still ersetzt
  await expect(list.getByRole("listitem", { name: "Sprachmodell: Nicht verbunden" })).toContainText("Demo: Die Assistentin antwortet nach festen Regeln");
  await expect(list.getByRole("listitem", { name: "Online-Zahlung: Nicht verbunden" })).toContainText("Demo: Es werden keine Zahlungen ausgelöst.");
  await expect(list.getByRole("listitem", { name: "E-Mail an dich: Nicht verbunden" })).toContainText("Demo: Es werden keine E-Mails verschickt.");

  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/einstellungen#verbindungen");
  await expect(card.getByRole("heading", { name: "Verbindungen" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test("Kalender: Abo erstellen, abrufen, widerrufen; Konto-Verbindung ohne Server-Schlüssel ehrlich als „bald verfügbar“", async ({ page, request }) => {
  await page.goto("/einstellungen#verbindungen");
  const card = page.locator("#verbindungen");
  const list = card.getByRole("list", { name: "Verbindungen" });
  await expect(list.getByRole("listitem", { name: "Google Kalender: Bald verfügbar" })).toContainText("In der Demo lässt sich kein Konto verbinden.");
  await expect(list.getByRole("listitem", { name: "Outlook / Microsoft 365: Bald verfügbar" })).toBeVisible();
  // ohne freigeschaltete Verbindung gibt es keinen „Verbinden“-Knopf – und der direkte Aufruf sagt es in einem Satz
  await expect(list.getByRole("link", { name: "Verbinden" })).toHaveCount(0);
  await page.goto("/api/connect/google_calendar/start");
  await expect(page).toHaveURL(/verbindung=nicht-verfuegbar/);
  await expect(page.locator("#verbindungen").getByRole("status")).toContainText("Diese Verbindung schalten wir gerade frei.");

  // Kalender-Abo: Adresse wird einmal gezeigt
  await card.getByRole("button", { name: "Kalender-Abo erstellen" }).click();
  const field = card.getByLabel(/Deine Abo-Adresse/);
  await expect(field).toHaveValue(/\/api\/ical\/[A-Za-z0-9_-]{32,}\.ics$/);
  const url = await field.inputValue();

  const res = await request.get(url);
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toContain("text/calendar");
  const ics = await res.text();
  expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
  expect(ics).toContain("BEGIN:VEVENT");
  expect(ics).not.toMatch(/\(Test \d+\)/);

  // nach dem Neuladen ist die Adresse nicht mehr sichtbar, das Abo aber gelistet und widerrufbar
  await page.reload();
  await expect(card.getByLabel(/Deine Abo-Adresse/)).toHaveCount(0);
  const feeds = card.getByRole("list", { name: "Kalender-Abos" });
  await expect(feeds.getByRole("listitem")).toHaveCount(1);
  await expect(feeds).toContainText("zuletzt abgerufen");
  await feeds.getByRole("button", { name: "Widerrufen" }).click();
  await expect(page.getByText("Abo widerrufen. Die Adresse funktioniert nicht mehr.")).toBeVisible();
  expect((await request.get(url)).status()).toBe(404);
  // unbekannte Adressen sehen genauso aus wie widerrufene
  expect((await request.get(url.replace(/[A-Za-z0-9_-]{8}\.ics$/, "AAAAAAAA.ics"))).status()).toBe(404);

  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/einstellungen#verbindungen");
  await expect(card.getByRole("button", { name: "Kalender-Abo erstellen" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});
