import { expect, test } from "@playwright/test";

test("CSP mit Nonce: Kopfzeile ohne 'unsafe-inline' für Skripte, jedes Skript trägt den Nonce, keine Verstöße", async ({ page }) => {
  const violations: string[] = [];
  page.on("console", (m) => {
    if (/Content Security Policy|Refused to (execute|load)/i.test(m.text())) violations.push(m.text());
  });
  for (const path of ["/", "/hotel", "/login", "/start", "/gespraeche"]) {
    const res = await page.goto(path);
    const csp = res!.headers()["content-security-policy"] ?? "";
    const script = csp.split("; ").find((d) => d.startsWith("script-src")) ?? "";
    expect(script, path).toMatch(/'nonce-[A-Za-z0-9+/=]+' 'strict-dynamic'/);
    expect(script, path).not.toContain("'unsafe-inline'");
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    // Jedes Skript im ausgelieferten HTML trägt den Nonce dieser Antwort (nachgeladene erlaubt 'strict-dynamic')
    const raw = await page.request.get(path);
    const html = await raw.text();
    const nonce = /'nonce-([^']+)'/.exec(raw.headers()["content-security-policy"] ?? "")![1];
    // Daten-Blöcke (JSON-LD) werden nicht ausgeführt und fallen nicht unter script-src
    const tags = (html.match(/<script\b[^>]*>/g) ?? []).filter((t) => !/type="application\/(ld\+)?json"/.test(t));
    expect(tags.length, path).toBeGreaterThan(0);
    expect(tags.filter((t) => !t.includes(`nonce="${nonce}"`)), path).toEqual([]);
  }
  // ein neuer Nonce je Anfrage
  const a = (await page.goto("/login"))!.headers()["content-security-policy"];
  const b = (await page.goto("/login"))!.headers()["content-security-policy"];
  expect(a).not.toBe(b);
  expect(violations).toEqual([]);
});
