import { expect, test } from "@playwright/test";

const NAV: [string, string][] = [
  ["Start", "/start"],
  ["Gespräche", "/gespraeche"],
  ["Termine", "/termine"],
  ["Trainer·innen", "/ressourcen"],
  ["Mitglieder", "/kontakte"],
  ["Mitglieder zurückholen", "/zurueckholen"],
  ["Assistentin", "/assistentin"],
  ["Einstellungen", "/einstellungen"],
];

test("Hauptnavigation: acht Punkte, jeder öffnet seine Seite", async ({ page }) => {
  await page.goto("/start");
  const nav = page.getByRole("navigation", { name: "Hauptnavigation" });
  await expect(nav.getByRole("link")).toHaveCount(8);
  for (const [label, path] of NAV) {
    await nav.getByRole("link", { name: label, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await expect(page.getByRole("heading", { level: 1 }).first()).toHaveText(label === "Gespräche" ? "Gespräche" : label);
    await expect(nav.getByRole("link", { name: label, exact: true })).toHaveAttribute("aria-current", "page");
  }
});

test("Alte Pfade leiten weiter und behalten Parameter", async ({ page }) => {
  const cases: [string, RegExp][] = [
    ["/uebersicht", /\/start$/],
    ["/nachrichten?status=team_required", /\/gespraeche\?status=team_required$/],
    ["/kalender", /\/termine$/],
    ["/mitgliedschaften?status=completed&tage=30", /\/kontakte\?status=completed&tage=30$/],
    ["/datenschutz", /\/kontakte$/],
    ["/kampagnen", /\/zurueckholen$/],
    ["/wissen", /\/assistentin$/],
    ["/kanaele", /\/einstellungen$/],
  ];
  for (const [from, to] of cases) {
    await page.goto(from);
    await expect(page).toHaveURL(to);
  }
});

test("Start: Anmeldungen der letzten 30 Tage stimmen mit Kontakte überein", async ({ page }) => {
  await page.goto("/start");
  await page.getByText("Mehr Details").click();
  const value = await page.getByText("Anmeldungen abgeschlossen").locator("xpath=following-sibling::p[1]").textContent();
  await page.getByRole("link", { name: "Abgeschlossene Anmeldungen ansehen" }).click();
  await expect(page).toHaveURL(/status=completed&tage=30/);
  await expect(page.getByRole("link", { name: new RegExp(`Anmeldung abgeschlossen · letzte 30 Tage \\(${value!.trim()}\\)`) })).toBeVisible();
  await expect(page.getByRole("list", { name: "Kontakte" }).getByRole("listitem")).toHaveCount(Number(value));
});

test("Kontakte: Kontaktkarte bündelt Anmeldung, Erlaubnisse und Datenschutz", async ({ page }) => {
  await page.goto("/kontakte?status=unknown");
  await page.getByRole("list", { name: "Kontakte" }).getByRole("link").first().click();
  const card = page.getByRole("complementary", { name: "Kontaktkarte" });
  await expect(card.getByText("Status unklar")).toBeVisible();
  await expect(card.getByText("Erinnerungen")).toBeVisible();
  await expect(card.getByText("Werbung")).toBeVisible();
  await expect(card.getByRole("button", { name: "Export" })).toBeVisible();
  await expect(card.getByRole("button", { name: "Abschluss bestätigen" })).toBeVisible();
});

test("Assistentin: Fragebogen und Testchat antworten mit den Angaben", async ({ page }) => {
  await page.goto("/assistentin");
  await expect(page.getByRole("heading", { name: "Über dein Studio" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Wann hast du geöffnet?" })).toBeVisible();
  const chat = page.getByRole("region", { name: "Testchat" });
  await chat.getByRole("button", { name: "Wann habt ihr geöffnet?" }).click();
  await expect(page).toHaveURL(/test=/);
  await expect(chat.getByText(/Montag bis Freitag 6:00–23:00 Uhr/)).toBeVisible();
  await chat.getByLabel("Nachricht an die Assistentin").fill("Und was kostet ein Abo?");
  await chat.getByRole("button", { name: "Senden" }).click();
  await expect(chat.getByText(/Flex: 39,90 €/)).toBeVisible();
});

test("375 px: alle Seiten ohne horizontales Scrollen, Demo-Aktionen im Demo-Menü", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  for (const [, path] of NAV) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, `${path} scrollt horizontal`).toBeLessThanOrEqual(0);
  }
  await page.getByRole("button", { name: "Navigation öffnen" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Demo-Menü" }).click();
  await expect(page.getByRole("menuitem", { name: "24 Stunden simulieren" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Demo zurücksetzen" })).toBeVisible();
});

test("Begriffe aus dem Branchenpaket: Hotel sagt Buchungen/Gäste, Handwerk Anfragen", async ({ page }) => {
  await page.goto("/start");
  const nav = page.getByRole("navigation", { name: "Hauptnavigation" });
  await page.getByLabel("Betrieb", { exact: true }).first().selectOption({ label: "Demo-Hotel am See" });
  await expect(nav.getByRole("link", { name: "Buchungen", exact: true })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Gäste", exact: true })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Zimmer", exact: true })).toBeVisible();
  await page.goto("/assistentin");
  await expect(page.getByRole("heading", { name: "Über dein Hotel" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Wann ist Check-in und Check-out?" })).toBeVisible();

  await page.getByLabel("Betrieb", { exact: true }).first().selectOption({ label: "Demo-Handwerk Meister Klein" });
  await expect(nav.getByRole("link", { name: "Anfragen", exact: true })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Kund·innen", exact: true })).toBeVisible();

  // zurück zum Fitness-Demo, damit Folgetests den Ausgangszustand haben
  await page.getByLabel("Betrieb", { exact: true }).first().selectOption({ label: "Demo-Studio Nord" });
  await expect(nav.getByRole("link", { name: "Termine", exact: true })).toBeVisible();
});

test("Unbekannte Adresse: verständliche Seite mit genau einem nächsten Schritt", async ({ page }) => {
  const res = await page.goto("/diese-seite-gibt-es-nicht");
  expect(res?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1, name: "Diese Seite gibt es nicht" })).toBeVisible();
  await page.getByRole("link", { name: "Zur Startseite" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Start" })).toBeVisible();
});
