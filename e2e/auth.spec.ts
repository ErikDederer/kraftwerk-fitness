import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { totp } from "../tests/support/totp";
import { login, OWNER, PASSWORD, STAFF } from "./helpers";

test("ohne Anmeldung wird zum Login umgeleitet", async ({ page }) => {
  await page.goto("/gespraeche");
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByText("Demo · Keine echten Nachrichten, Verträge oder Zahlungen")).toBeVisible();
});

test("falsches Passwort zeigt neutrale Fehlermeldung", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("E-Mail").fill(OWNER.email);
  await page.getByLabel("Passwort").fill("falsches-passwort-123");
  await page.getByRole("button", { name: "Anmelden" }).click();
  await expect(page.getByText("Anmeldung fehlgeschlagen. Bitte Zugangsdaten prüfen.")).toBeVisible();
});

test("Anmeldung und Abmeldung", async ({ page }) => {
  await login(page);
  await expect(page.getByText(OWNER.name).first()).toBeVisible();
  await page.getByRole("button", { name: "Abmelden" }).first().click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/start");
  await expect(page).toHaveURL(/\/login/);
});

test("Kette: Inhaber·in wechselt das Studio und sieht nur dessen Daten", async ({ page }) => {
  await login(page);
  // Liste ist virtualisiert: gezielt über die Suche prüfen statt auf das DOM der ganzen Liste
  await page.goto("/gespraeche?q=Lea");
  await expect(page.getByText("Lea Schneider").first()).toBeVisible();
  await page.getByLabel("Betrieb", { exact: true }).first().selectOption({ label: "Demo-Studio Süd" });
  await expect(page.getByRole("heading", { level: 1, name: "Start" })).toBeVisible();
  await page.goto("/gespraeche?q=Lea");
  await expect(page.getByText("Keine Gespräche gefunden.")).toBeVisible();
  await page.goto("/gespraeche?q=Mara");
  await expect(page.getByText("Mara Vogt").first()).toBeVisible();
  await page.getByLabel("Betrieb", { exact: true }).first().selectOption({ label: "Demo-Studio Nord" });
  await expect(page.getByRole("heading", { level: 1, name: "Start" })).toBeVisible();
});

test("Team eines Studios sieht keine Daten eines anderen Studios", async ({ page }) => {
  await login(page, "team@studio-sued.test");
  await page.goto("/gespraeche");
  await expect(page.getByText("Mara Vogt").first()).toBeVisible();
  await expect(page.getByText("Lea Schneider")).toHaveCount(0);
  await expect(page.getByLabel("Betrieb", { exact: true })).toHaveCount(0);
});

test("Self-Service: registrieren, Studio anlegen, Inbox einrichten, Wissen eintragen", async ({ page }) => {
  const email = `neu-${Date.now()}@studio-e2e.test`;
  await page.goto("/registrieren");
  await page.locator("[data-branch=fitness]").click();
  await page.getByRole("button", { name: "Weiter als Fitnessstudio" }).click();
  await page.getByLabel("E-Mail").fill(email);
  await page.getByLabel(/Passwort/).fill("e2e-passwort-sicher-123");
  await page.getByLabel(/Unternehmer/).check();
  await page.getByLabel(/AGB/).check();
  await page.getByRole("button", { name: "Konto anlegen" }).click();
  // Konto anlegen + erste Übersetzung der Einrichtung dauern auf langsamen Runnern länger als 5 s
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 20_000 });

  await page.getByLabel("Name des Betriebs").fill("E2E Studio Mitte");
  await page.getByLabel("Dein Name").fill("Pat Tester");
  await page.getByText("Start · 249 €/Monat").click();
  await page.getByRole("button", { name: "Betrieb anlegen" }).click();
  await expect(page.getByRole("heading", { name: "Einrichtung – E2E Studio Mitte" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Kanäle verbinden" })).toBeVisible();

  // Team-Inbox wurde beim Anlegen automatisch eingerichtet – ein Knopf je Kanal
  const wa = page.getByRole("list", { name: "Kanäle" }).getByRole("listitem", { name: "WhatsApp" });
  await wa.getByRole("button", { name: "Verbinden" }).click();
  await expect(wa.getByText("Verbunden", { exact: true })).toBeVisible();

  await expect(page.getByText("Schritt 2 von 4")).toBeVisible();
  await page.getByRole("link", { name: "Weiter", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Über dein Studio" })).toBeVisible();
  const editor = page.getByRole("textbox", { name: "Wann hast du geöffnet?" });
  await expect(editor).toHaveAttribute("placeholder", /Beispiel:/);
  await editor.fill("Mo–Fr 7–22 Uhr (E2E)");
  await expect(page.getByRole("status").filter({ hasText: "Gespeichert" }).first()).toBeVisible();

  // Jederzeit unterbrechbar: „Später weitermachen“ führt zu Start mit Checkliste
  await page.getByRole("link", { name: "Später weitermachen" }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Start" })).toBeVisible();
  const open = page.getByRole("region", { name: "Noch offen" });
  await expect(open.getByText(/von 4 erledigt/)).toBeVisible();
  await expect(open.getByRole("link", { name: "Abo abschließen" })).toBeVisible();
  await expect(open.getByText("Einen Kanal verbinden")).toBeVisible();

  await page.goto("/onboarding?schritt=testchat");
  await expect(page.getByText("Schritt 4 von 4")).toBeVisible();
  await page.getByRole("button", { name: "Fertig – zu Start" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Start" })).toBeVisible();
});

test("Angemeldet ohne Studio → Einrichtung", async ({ page }) => {
  const email = `ohne-${Date.now()}@studio-e2e.test`;
  await page.goto("/registrieren");
  await page.locator("[data-branch=fitness]").click();
  await page.getByRole("button", { name: "Weiter als Fitnessstudio" }).click();
  await page.getByLabel("E-Mail").fill(email);
  await page.getByLabel(/Passwort/).fill("e2e-passwort-sicher-123");
  await page.getByLabel(/Unternehmer/).check();
  await page.getByLabel(/AGB/).check();
  await page.getByRole("button", { name: "Konto anlegen" }).click();
  // Konto anlegen + erste Übersetzung der Einrichtung dauern auf langsamen Runnern länger als 5 s
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 20_000 });
  await page.goto("/gespraeche");
  await expect(page).toHaveURL(/\/onboarding/);
});

test("Landingpage ist öffentlich und zeigt die Tarife aus der Datenbank", async ({ page }) => {
  await page.goto("/");
  // branchenneutral: kein Fitness-Begriff in der Überschrift, alle 14 Branchen als Kacheln
  await expect(page.getByRole("heading", { level: 1, name: "Die KI-Rezeption für deinen Betrieb" })).toBeVisible();
  await expect(page.locator("#preise")).not.toContainText(/Probetraining|Mitglied|Studio/);
  await expect(page.locator("#branchen").getByRole("listitem")).toHaveCount(14);
  await expect(page.getByText("249 €").first()).toBeVisible();
  await expect(page.getByText("449 €").first()).toBeVisible();
  await expect(page.getByText(/Mehrere Standorte: jeder weitere −20 %/).first()).toBeVisible();
  await page.getByRole("link", { name: "Impressum" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Impressum" })).toBeVisible();
});

test("Registrierung nur für Unternehmer; AGB und Datenschutz öffnen in neuem Tab; Preise mit Hinweis", async ({ page }) => {
  await page.goto("/registrieren");
  await page.locator("[data-branch=fitness]").click();
  await page.getByRole("button", { name: "Weiter als Fitnessstudio" }).click();
  await expect(page.getByRole("link", { name: "AGB" })).toHaveAttribute("href", "/agb");
  await expect(page.getByRole("link", { name: "AGB" })).toHaveAttribute("target", "_blank");
  await expect(page.getByRole("link", { name: "Datenschutzhinweise" })).toHaveAttribute("href", "/datenschutzerklaerung");
  await expect(page.getByRole("link", { name: "Datenschutzhinweise" })).toHaveAttribute("target", "_blank");
  await page.getByLabel("E-Mail").fill(`verbraucher-${Date.now()}@studio-e2e.test`);
  await page.getByLabel(/Passwort/).fill("e2e-passwort-sicher-123");
  await page.getByLabel(/AGB/).check();
  await page.getByRole("button", { name: "Konto anlegen" }).click();
  await expect(page.getByText(/als Unternehmer \(§ 14 BGB\) handelst/)).toBeVisible();
  await expect(page).toHaveURL(/\/registrieren/);

  await page.goto("/#preise");
  await expect(page.locator("#preise")).toContainText("Angebot nur für Unternehmer (§ 14 BGB).");
  await expect(page.locator("#preise").getByText("zzgl. USt. · Angebot nur für Unternehmer")).toHaveCount(2);
});

test("Rechtstexte: alle sechs Seiten öffentlich, als Entwurf gekennzeichnet, nicht indexiert, im Footer verlinkt", async ({ page }) => {
  const pages = [
    ["/impressum", "Impressum"],
    ["/datenschutzerklaerung", "Datenschutzerklärung"],
    ["/agb", "Allgemeine Geschäftsbedingungen"],
    ["/avv", "Vertrag zur Auftragsverarbeitung (AVV)"],
    ["/subprozessoren", "Unterauftragsverarbeiter"],
    ["/toms", "Technische und organisatorische Maßnahmen (TOMs)"],
  ] as const;
  for (const [path, heading] of pages) {
    await page.goto(path);
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
    await expect(page.getByRole("note").first()).toContainText("ENTWURF – rechtlich prüfen");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  }
  await page.goto("/subprozessoren");
  for (const name of ["Supabase", "Render", "Hetzner", "Cloudflare", "Anthropic", "OpenAI", "Meta", "Stripe"]) await expect(page.getByRole("cell", { name: new RegExp(name) }).first()).toBeVisible();
  await page.goto("/");
  const legal = page.getByRole("navigation", { name: "Rechtliches" });
  for (const label of ["Impressum", "Datenschutz", "AGB", "AVV", "Unterauftragsverarbeiter", "TOMs"]) await expect(legal.getByRole("link", { name: label, exact: true })).toBeVisible();
  await expect(page.getByText("Daten in der EU (Frankfurt) gespeichert").first()).toBeVisible();
});

test("Footer: jeder Link ist mindestens 24 px hoch (WCAG 2.5.8), auch bei 375 px", async ({ page }) => {
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 800 });
    for (const path of ["/", "/hotel", "/impressum"]) {
      await page.goto(path);
      const heights = await page.locator("footer a").evaluateAll((links) => links.map((a) => [a.textContent?.trim(), Math.round(a.getBoundingClientRect().height)] as const));
      expect(heights.length, path).toBeGreaterThan(2);
      for (const [text, h] of heights) expect(h, `${path} @${width}: ${text}`).toBeGreaterThanOrEqual(24);
    }
  }
});

test("Landingpage: Barrierefreiheit (axe, WCAG A/AA)", async ({ page }) => {
  // Geprüft wird der Endzustand – nicht ein halb eingeblendeter Beispiel-Chat
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  const serious = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(serious.map((v) => v.id)).toEqual([]);
});

test("Registrierung: alle Branchen als Kacheln mit Suche; ?branche=hotel startet mit Hotel", async ({ page }) => {
  await page.goto("/registrieren");
  await expect(page.getByRole("heading", { name: "Was für ein Betrieb bist du?" })).toBeVisible();
  await expect(page.locator("[data-branch]")).toHaveCount(30);
  await page.getByLabel("Branche suchen").fill("zimmer");
  await expect(page.locator("[data-branch=hotel]")).toBeVisible();
  await expect(page.locator("[data-branch=friseur]")).toHaveCount(0);

  await page.goto("/registrieren?branche=hotel");
  await expect(page.getByTestId("chosen-branch")).toContainText("Hotel");
  await expect(page.getByRole("heading", { name: "Konto anlegen" })).toBeVisible();
  await page.getByRole("button", { name: "Ändern" }).click();
  await expect(page.locator("[data-branch=hotel] input")).toBeChecked();
});

const LANDING = ["fitness", "beauty", "tattoo", "massage", "werkstatt", "fahrschule", "hotel", "ferienwohnung", "autovermietung", "verleih", "restaurant", "escape-room", "handwerk", "reinigung"];

test("Branchen-Unterseiten: alle 14 ohne Anmeldung erreichbar, mit eigener Überschrift und Registrierung für die Branche", async ({ page, request }) => {
  const titles = new Set<string>();
  for (const slug of LANDING) {
    const res = await request.get(`/${slug}`, { maxRedirects: 0 });
    expect(res.status(), slug).toBe(200);
    const html = await res.text();
    const h1 = /<h1[^>]*>(.*?)<\/h1>/.exec(html)?.[1] ?? "";
    expect(h1.length, slug).toBeGreaterThan(10);
    titles.add(h1);
    expect(html, slug).toMatch(/href="\/registrieren\?branche=[a-z_]+"/);
    expect(html, slug).toContain('rel="canonical"');
  }
  expect(titles.size).toBe(LANDING.length);

  // Von der Startseite zur Branche und weiter zur Registrierung
  await page.goto("/");
  await page.locator("#branchen").getByRole("link", { name: /Hotels & Pensionen/ }).click();
  await expect(page).toHaveURL(/\/hotel$/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Kommt dir das bekannt vor?" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Beispielgespräch" }).getByRole("listitem").first()).toBeVisible();
  await expect(page.getByText("249 €").first()).toBeVisible();
  // FAQ nutzt die Begriffe der Branche und klappt ohne JavaScript auf
  await page.getByText("Merken Gäste, dass sie mit einer KI schreiben?").click();
  await expect(page.getByText(/stellt sich in der ersten Nachricht als KI vor/)).toBeVisible();
  // Rechenbeispiel reagiert
  await page.getByLabel(/Nachrichten im Monat/).fill("600");
  await expect(page.getByText("30 Std.")).toBeVisible();
  await page.getByRole("link", { name: "14 Tage kostenlos testen" }).first().click();
  await expect(page).toHaveURL(/\/registrieren\?branche=hotel$/);
});

test("Öffentliche Seiten: Sitemap listet die Branchen; unbekannte Pfade → 404, geschützte → Login", async ({ request, page }) => {
  const sitemap = await (await request.get("/sitemap.xml")).text();
  for (const slug of LANDING) expect(sitemap).toContain(`/${slug}</loc>`);
  expect((await request.get("/robots.txt")).status()).toBe(200);
  expect((await request.get("/hotel/opengraph-image")).headers()["content-type"]).toContain("image/png");
  for (const path of ["/gibt-es-nicht", "/einstellungen-alt", "/foo/bar", "/api/gibt-es-nicht"]) {
    const unknown = await request.get(path, { maxRedirects: 0 });
    expect(unknown.status(), path).toBe(404);
  }
  const page404 = await page.goto("/gibt-es-nicht");
  expect(page404?.status()).toBe(404);
  await expect(page).toHaveURL(/\/gibt-es-nicht$/);
  await expect(page.getByRole("heading", { level: 1, name: "Diese Seite gibt es nicht" })).toBeVisible();
  for (const path of ["/start", "/gespraeche", "/einstellungen", "/termine/neu", "/onboarding"]) {
    const res = await request.get(path, { maxRedirects: 0 });
    expect(res.status(), path).toBe(307);
    expect(res.headers().location, path).toContain("/login");
  }
});

for (const path of ["/hotel", "/handwerk", "/restaurant"]) {
  test(`Branchen-Unterseite ${path}: Barrierefreiheit (axe) und 375 px ohne horizontales Scrollen`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    const serious = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 2).join(", ")}`)).toEqual([]);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });
}

test("Zwei-Faktor-Anmeldung: einrichten, beim nächsten Login nach dem Code gefragt, wieder ausschalten", async ({ page }) => {
  test.setTimeout(150_000);
  // eigenes Konto (Team), damit die gemeinsame Sitzung der anderen Tests unberührt bleibt
  await login(page, STAFF.email);
  await page.goto("/einstellungen#sicherheit");
  const card = page.locator("#sicherheit");
  await card.getByRole("button", { name: "Zwei-Faktor-Anmeldung einrichten" }).click();
  await expect(card.getByAltText("QR-Code für die Authenticator-App")).toBeVisible();
  const secret = (await card.getByTestId("mfa-secret").innerText()).trim();

  // falscher Code: verständliche Meldung, nichts eingeschaltet
  await card.getByLabel(/6-stelligen Code/).fill("000000");
  await card.getByRole("button", { name: "Einschalten" }).click();
  await expect(page.getByText(/Der Code stimmt nicht\. Prüf die Uhrzeit deines Handys/)).toBeVisible();

  await card.getByLabel(/6-stelligen Code/).fill(totp(secret));
  await card.getByRole("button", { name: "Einschalten" }).click();
  await expect(card.getByText(/Eingeschaltet – bei der Anmeldung fragen wir nach dem Code/)).toBeVisible();
  try {
    await page.getByRole("button", { name: "Abmelden" }).first().click();
    await expect(page).toHaveURL(/\/login/);

    // Passwort allein genügt nicht mehr
    await page.getByLabel("E-Mail").fill(STAFF.email);
    await page.getByLabel("Passwort").fill(PASSWORD);
    await page.getByRole("button", { name: "Anmelden" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Code aus deiner App" })).toBeVisible();
    await page.goto("/gespraeche");
    await expect(page).toHaveURL(/\/login\/code/);
    await page.getByLabel("Code").fill("123456");
    await page.getByRole("button", { name: "Bestätigen" }).click();
    await expect(page.getByText(/Der Code stimmt nicht oder ist abgelaufen/)).toBeVisible();

    // Supabase nimmt denselben Code nicht zweimal – auf das nächste Zeitfenster warten
    const used = totp(secret);
    await expect.poll(() => totp(secret), { timeout: 40_000, intervals: [1000] }).not.toBe(used);
    await page.getByLabel("Code").fill(totp(secret));
    await page.getByRole("button", { name: "Bestätigen" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Start" })).toBeVisible();
  } finally {
    await page.goto("/einstellungen#sicherheit");
    if (page.url().includes("/login/code")) {
      const used = totp(secret);
      await expect.poll(() => totp(secret), { timeout: 40_000, intervals: [1000] }).not.toBe(used);
      await page.getByLabel("Code").fill(totp(secret));
      await page.getByRole("button", { name: "Bestätigen" }).click();
      await page.goto("/einstellungen#sicherheit");
    }
    await page.locator("#sicherheit").getByRole("button", { name: "Ausschalten" }).click();
    await expect(page.getByText("Zwei-Faktor-Anmeldung ausgeschaltet.")).toBeVisible();
  }
});

test("Neuer Friseur: Branche wählen → Fragebogen → Testchat bucht einen Termin – in vier Schritten", async ({ page }) => {
  test.setTimeout(120_000);
  const email = `friseur-${Date.now()}@studio-e2e.test`;
  await page.goto("/registrieren");
  await page.locator("[data-branch=friseur]").click();
  await page.getByRole("button", { name: /^Weiter als / }).click();
  await page.getByLabel("E-Mail").fill(email);
  await page.getByLabel(/Passwort/).fill("e2e-passwort-sicher-123");
  await page.getByLabel(/Unternehmer/).check();
  await page.getByLabel(/AGB/).check();
  await page.getByRole("button", { name: "Konto anlegen" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 20_000 });

  // Schritt 1: Betrieb
  await expect(page.getByText("Schritt 1 von 4")).toBeVisible();
  await page.getByLabel("Name des Betriebs").fill("E2E Salon Kamm");
  await page.getByLabel("Dein Name").fill("Kim Tester");
  await page.getByText("Start · 249 €/Monat").click();
  await page.getByRole("button", { name: "Betrieb anlegen" }).click();

  // Schritt 2: Kanäle – lässt sich überspringen
  await expect(page.getByText("Schritt 2 von 4")).toBeVisible();
  await page.getByRole("link", { name: "Weiter", exact: true }).click();

  // Schritt 3: Fragebogen mit den Begriffen und Beispielen der Branche
  await expect(page.getByText("Schritt 3 von 4")).toBeVisible();
  const hours = page.getByRole("textbox", { name: "Wann hast du geöffnet?" });
  await expect(hours).toHaveAttribute("placeholder", /Beispiel:/);
  await hours.fill("Di–Sa 9–18 Uhr");
  await expect(page.getByRole("status").filter({ hasText: "Gespeichert" }).first()).toBeVisible();
  await page.getByRole("link", { name: "Weiter", exact: true }).click();

  // Schritt 4: Testchat – die Assistentin bucht sofort einen Termin
  await expect(page.getByText("Schritt 4 von 4")).toBeVisible();
  const chat = page.getByRole("region", { name: "Testchat" });
  const say = async (text: string) => {
    await chat.getByPlaceholder("Frag etwas …").fill(text);
    await chat.getByRole("button", { name: "Senden" }).click();
  };
  await say("Ich möchte einen Termin buchen");
  await expect(chat.getByText(/An welchem Tag und zu welcher Tageszeit/)).toBeVisible({ timeout: 20_000 });
  await say("Nächste Woche vormittags");
  await expect(chat.getByText(/freie Zeiten gefunden/)).toBeVisible({ timeout: 20_000 });
  await say("1");
  await expect(chat.getByText(/Soll ich das verbindlich/)).toBeVisible({ timeout: 20_000 });
  await say("Ja");
  await expect(chat.getByText(/ist bestätigt/)).toBeVisible({ timeout: 20_000 });

  await page.getByRole("button", { name: "Fertig – zu Start" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Start" })).toBeVisible();
});
