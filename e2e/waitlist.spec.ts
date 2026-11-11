import { expect, test } from "@playwright/test";
import postgres from "postgres";

const dbUrl = process.env.SUPABASE_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";

test("Warteliste: offener Eintrag steht über dem Kalender und lässt sich entfernen", async ({ page }) => {
  const sql = postgres(dbUrl, { max: 1 });
  let entryId = "";
  try {
    const [row] = await sql`
      insert into public.waitlist_entries (business_id, contact_id, conversation_id, service_id, date_from, date_to, time_of_day)
      select v.business_id, v.contact_id, v.id, s.id, current_date + 3, current_date + 4, 'afternoon'
        from public.conversations v
        join public.businesses b on b.id = v.business_id and b.name = 'Demo-Studio Nord'
        join public.contacts c on c.id = v.contact_id and not c.is_test and c.anonymized_at is null
        join public.services s on s.business_id = b.id and s.active
       order by v.created_at, s.sort limit 1
      returning id, (select display_name from public.contacts where id = contact_id) as name`;
    entryId = row.id as string;

    await page.goto("/termine");
    const list = page.getByRole("list", { name: "Warteliste" });
    await expect(page.getByRole("heading", { name: "Warteliste (1)" })).toBeVisible();
    await expect(list.getByText(row.name as string)).toBeVisible();
    await expect(list.getByText(/nachmittags/)).toBeVisible();
    await expect(list.getByText("Wartet")).toBeVisible();

    // 375 px: kein horizontales Scrollen durch die Karte
    await page.setViewportSize({ width: 375, height: 812 });
    await expect(list.getByText(row.name as string)).toBeVisible();

    await list.getByRole("button", { name: /von der Warteliste entfernen/ }).click();
    await expect(page.getByText("Von der Warteliste entfernt.")).toBeVisible();
    await expect(page.getByRole("heading", { name: /Warteliste/ })).toHaveCount(0);
  } finally {
    if (entryId) await sql`delete from public.waitlist_entries where id = ${entryId}`;
    await sql.end();
  }
});
