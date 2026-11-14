import "server-only";
import type { OpeningSetup } from "@/domain/opening";
import type { Db } from "@/server/supabase/clients";

/** Öffnungszeiten, Betriebsferien und Feiertagsregel eines Betriebs (jede Abfrage auf businessId begrenzt). */
export async function loadOpeningSetup(db: Db, businessId: string, business?: { federal_state: string | null; closed_on_holidays: boolean } | null): Promise<OpeningSetup> {
  const today = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  const [hours, closures, own] = await Promise.all([
    db.from("opening_hours").select("weekday, opens, closes").eq("business_id", businessId).order("weekday").order("opens"),
    db.from("closures").select("date_from, date_to, label").eq("business_id", businessId).gte("date_to", today).order("date_from").limit(50),
    business ? Promise.resolve({ data: business }) : db.from("businesses").select("federal_state, closed_on_holidays").eq("id", businessId).single(),
  ]);
  return {
    rules: (hours.data ?? []).map((r) => ({ weekday: r.weekday, opens: r.opens, closes: r.closes })),
    closures: (closures.data ?? []).map((c) => ({ from: c.date_from, to: c.date_to, label: c.label })),
    state: own.data?.federal_state ?? null,
    closedOnHolidays: own.data?.closed_on_holidays ?? true,
  };
}
