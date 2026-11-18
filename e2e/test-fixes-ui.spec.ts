import { expect, test } from "@playwright/test";
import { newTestConversation, simSay } from "./helpers";

/** Korrekturen nach dem Test: Einstellungen in Tabs, Testchat ohne Sprung, Testgespräche ausgeblendet. */

test("Einstellungen: sechs Tabs, Anker öffnen den richtigen Tab, keine leeren Überschriften", async ({ page }) => {
  await page.goto("/einstellungen");
  const tabs = page.getByRole("tablist", { name: "Bereiche der Einstellungen" });
  await expect(tabs.getByRole("tab")).toHaveText(["Kanäle", "Öffnungszeiten", "Team", "Tarif", "Konto", "Daten"]);
  await expect(tabs.getByRole("tab", { name: "Kanäle" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("heading", { level: 2, name: "Kanäle" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Team" })).toBeHidden();

  // Tab wechseln: Inhalt wechselt, der Anker merkt sich den Tab
  await tabs.getByRole("tab", { name: "Team" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Team" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Kanäle" })).toBeHidden();
  await expect(page).toHaveURL(/\/einstellungen#team$/);
  await page.reload();
  await expect(tabs.getByRole("tab", { name: "Team" })).toHaveAttribute("aria-selected", "true");

  // Alte Anker auf Abschnitte landen im passenden Tab
  for (const [hash, tab, heading] of [
    ["#verbindungen", "Kanäle", "Verbindungen"],
    ["#sicherheit", "Konto", "Sicherheit deines Kontos"],
    ["#aufbewahrung", "Daten", "Datenaufbewahrung"],
    ["#tarif", "Tarif", "Tarif & Budget"],
    ["#oeffnungszeiten", "Öffnungszeiten", "Öffnungszeiten & Feiertage"],
  ] as const) {
    await page.goto(`/einstellungen${hash}`);
    await expect(tabs.getByRole("tab", { name: tab })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("heading", { level: 2, name: heading })).toBeVisible();
  }
  // Rückkehr von Stripe öffnet „Tarif“
  await page.goto("/einstellungen?abo=abgebrochen");
  await expect(tabs.getByRole("tab", { name: "Tarif" })).toHaveAttribute("aria-selected", "true");

  // Jede sichtbare Überschrift hat Text und sichtbaren Inhalt danach (vorher: vier leere im zugeklappten „Erweitert“)
  await page.goto("/einstellungen#kanaele");
  for (const t of ["Kanäle", "Öffnungszeiten", "Team", "Tarif", "Konto", "Daten"]) {
    await tabs.getByRole("tab", { name: t }).click();
    const empty = await page.locator("main").evaluate((main) =>
      [...main.querySelectorAll<HTMLElement>("h1, h2, h3, h4")]
        .filter((h) => h.offsetParent !== null)
        .filter((h) => {
          const text = h.innerText.trim();
          const rest = (h.parentElement?.innerText ?? "").replace(h.innerText, "").trim();
          return !text || !rest;
        })
        .map((h) => h.outerHTML.slice(0, 80)),
    );
    expect(empty, t).toEqual([]);
  }
  await tabs.getByRole("tab", { name: "Kanäle" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Erweitert" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 3, name: "Sprachmodell" })).toBeVisible();
});

test("Testchat der Assistentin: nach dem Senden springt die Seite nicht", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 700 });
  await page.goto("/assistentin");
  const chat = page.getByRole("region", { name: "Testchat" });
  const input = chat.getByLabel("Nachricht an die Assistentin");
  // Gemessen wird nur das Senden selbst (fill() scrollt das Feld bei Bedarf in den sichtbaren Bereich)
  for (const [text, answer] of [
    ["Wann habt ihr geöffnet?", /digitale Assistenz \(KI\)/],
    ["Und am Wochenende?", /Wochenende/],
  ] as const) {
    await input.fill(text);
    const before = await page.evaluate(() => window.scrollY);
    await input.press("Enter");
    await expect(chat.getByText(answer).first()).toBeVisible({ timeout: 15_000 });
    await expect(chat.getByText(/schreibt …/)).toHaveCount(0, { timeout: 15_000 });
    const after = await page.evaluate(() => window.scrollY);
    expect(Math.abs(after - before), text).toBeLessThanOrEqual(2);
  }
  // der Chatverlauf selbst steht am Ende
  const log = chat.locator("[aria-live=polite]");
  const atEnd = await log.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop <= 2);
  expect(atEnd).toBe(true);
});

test("Gespräche: Testgespräche sind ausgeblendet und erscheinen unter dem Filter „Test“", async ({ page }) => {
  const { contactName } = await newTestConversation(page);
  await simSay(page, "Hallo, nur ein Test");
  await page.keyboard.press("Escape");
  const list = page.getByRole("list", { name: "Gespräche" });
  // direkt nach dem Anlegen steht die Liste im Filter „Test“
  await expect(page).toHaveURL(/test=1/);
  await expect(list.getByText(contactName)).toBeVisible();

  await page.goto("/gespraeche");
  await expect(page.getByRole("link", { name: "Test", exact: true })).not.toHaveAttribute("aria-current", "true");
  await expect(list.getByText(contactName)).toHaveCount(0);
  await page.getByLabel("Gespräche durchsuchen").fill(contactName);
  await page.getByLabel("Gespräche durchsuchen").press("Enter");
  await expect(page.getByText("Keine Gespräche gefunden.")).toBeVisible();

  await page.getByRole("link", { name: "Test", exact: true }).click();
  await expect(page).toHaveURL(/test=1/);
  await expect(page.getByRole("link", { name: "Test", exact: true })).toHaveAttribute("aria-current", "true");
  await expect(list.getByText(contactName)).toBeVisible();
  // nur Testgespräche: keine echten Kontakte aus dem Seed
  await page.goto("/gespraeche");
  await expect(list.getByRole("link").first()).toBeVisible();
  const real = await list.getByRole("link").allTextContents();
  expect(real.some((n) => n.includes(contactName))).toBe(false);
});
