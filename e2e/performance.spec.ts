import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { explainAppQueries } from "../tests/support/explain";
import { OWNER } from "./helpers";

/**
 * Lasttest – nur nach `pnpm db:seed --large` mit E2E_LARGE=1:
 * 1 Gespräch mit 3.000 Nachrichten, 10.000 Kontakte, 500 Gespräche.
 * Akzeptanz: Seiten < 2 s interaktiv, flüssiges Nachladen, keine Abfrage > 200 ms.
 */
test.skip(!process.env.E2E_LARGE, "nur mit E2E_LARGE=1 nach pnpm db:seed --large");
test.describe.configure({ mode: "serial" });

/** Einmal aufwärmen: im Dev-Server wird jede Seite beim ersten Aufruf kompiliert – gemessen wird danach. */
test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage({ storageState: "playwright/.auth/owner.json", baseURL: `http://localhost:${process.env.E2E_PORT ?? 3005}` });
  for (const path of ["/start", "/gespraeche", "/kontakte", `/gespraeche?c=${await longConversationId()}`]) {
    await page.goto(path);
    await page.getByRole("heading", { level: 1 }).first().waitFor();
  }
  await page.close();
});

const dbUrl = process.env.SUPABASE_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";

async function longConversationId() {
  const sql = postgres(dbUrl, { max: 1 });
  try {
    const [row] = await sql`select v.id from public.conversations v join public.contacts c on c.id = v.contact_id where c.display_name = 'Lasttest Langes Gespräch'`;
    return row.id as string;
  } finally {
    await sql.end();
  }
}

test("Gespräch mit 3.000 Nachrichten öffnet < 2 s; Hochscrollen lädt ältere und hält die Position", async ({ page }) => {
  const id = await longConversationId();
  await page.goto("/start");
  const started = Date.now();
  await page.goto(`/gespraeche?c=${id}`);
  const thread = page.getByTestId("chat-scroller");
  await expect(thread.getByText("Nachricht 3000 – Frage der Kundin")).toBeVisible();
  const ms = Date.now() - started;
  console.log(`Verlauf sichtbar nach ${ms} ms`);
  expect(ms).toBeLessThan(2000);

  const items = thread.locator('ol[aria-label="Nachrichtenverlauf"] > li');
  await expect(items).toHaveCount(50);
  // Erst nach der Hydration springt der Verlauf ans Ende und beobachtet den oberen Rand –
  // vorher wäre scrollTop = 0 wirkungslos (langsame CI-Runner).
  await expect.poll(() => thread.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await thread.evaluate((el) => (el.scrollTop = 0));
  await expect(items).toHaveCount(100);
  // die bisher oberste Nachricht ist weiter sichtbar → Scrollposition gehalten
  await expect(thread.getByText("Nachricht 2951 – Antwort der Assistentin")).toBeInViewport();
  await thread.evaluate((el) => (el.scrollTop = 0));
  await expect(items).toHaveCount(150);
});

test("10.000 Kontakte: virtualisierte Liste lädt beim Scrollen nach, DOM bleibt klein; Suche serverseitig", async ({ page }) => {
  const started = Date.now();
  await page.goto("/kontakte");
  const list = page.getByRole("list", { name: "Kontakte" });
  await expect(list.getByRole("listitem").first()).toBeVisible();
  expect(Date.now() - started).toBeLessThan(2000);
  await expect(page.getByRole("link", { name: /Alle \(10\.?0\d\d\)/ })).toBeVisible();

  for (let i = 0; i < 6; i++) {
    await page.mouse.wheel(0, 4000);
    await page.waitForTimeout(250);
  }
  const maxPos = await list.getByRole("listitem").evaluateAll((els) => Math.max(...els.map((e) => Number(e.getAttribute("aria-posinset")))));
  expect(maxPos).toBeGreaterThan(100);
  expect(await list.getByRole("listitem").count()).toBeLessThan(120);

  await page.getByLabel("Kontakt suchen").fill("Kontakt 0999");
  await expect(page).toHaveURL(/q=Kontakt/);
  await expect(list.getByRole("listitem")).toHaveCount(10);
});

test("Gesprächsliste mit 500 Gesprächen und Start laden < 2 s", async ({ page }) => {
  for (const path of ["/gespraeche", "/start"]) {
    const started = Date.now();
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    expect(Date.now() - started).toBeLessThan(2000);
  }
});

test("Keine App-Abfrage über 200 ms (EXPLAIN ANALYZE mit RLS)", async () => {
  const rows = await explainAppQueries(dbUrl, OWNER.email);
  for (const r of rows) console.log(`${r.ms} ms  ${r.name}`);
  expect(rows.filter((r) => r.ms > 200)).toEqual([]);
});
