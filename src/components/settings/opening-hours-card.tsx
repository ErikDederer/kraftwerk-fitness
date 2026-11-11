import { formatHoursInput, openingStatusLine } from "@/domain/opening";
import type { StaffContext } from "@/server/auth/context";
import { loadOpeningSetup } from "@/server/opening";
import { OpeningHoursForm } from "./opening-hours-form";

const dmy = (ymd: string) => `${ymd.slice(8, 10)}.${ymd.slice(5, 7)}.${ymd.slice(0, 4)}`;

/** Öffnungszeiten je Wochentag, Feiertage je Bundesland und geschlossene Tage. */
export async function OpeningHoursCard({ ctx, canEdit }: { ctx: StaffContext; canEdit: boolean }) {
  const [setup, { data: closures }] = await Promise.all([
    loadOpeningSetup(ctx.db, ctx.businessId),
    ctx.db.from("closures").select("id, date_from, date_to, label").eq("business_id", ctx.businessId).order("date_from").limit(50),
  ]);
  return (
    <OpeningHoursForm
      initialDays={[1, 2, 3, 4, 5, 6, 7].map((weekday) => formatHoursInput(setup.rules, weekday))}
      initialState={setup.state ?? ""}
      initialClosedOnHolidays={setup.closedOnHolidays}
      closures={(closures ?? []).map((c) => ({ id: c.id, label: c.label, period: c.date_from === c.date_to ? dmy(c.date_from) : `${dmy(c.date_from)} bis ${dmy(c.date_to)}` }))}
      status={openingStatusLine(new Date(), setup) ?? null}
      canEdit={canEdit}
    />
  );
}
