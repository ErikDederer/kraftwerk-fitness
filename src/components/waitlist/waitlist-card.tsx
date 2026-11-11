import { Hourglass } from "lucide-react";
import { waitlistPeriodLabel, type TimeOfDay } from "@/domain/waitlist";
import { formatSlotShort } from "@/lib/time";
import type { StaffContext } from "@/server/auth/context";
import { RemoveWaitlistButton } from "./remove-button";

/** Offene Einträge der Warteliste – erscheint nur, wenn jemand wartet. */
export async function WaitlistCard({ ctx }: { ctx: StaffContext }) {
  const { data } = await ctx.db
    .from("waitlist_entries")
    .select("id, status, date_from, date_to, time_of_day, party_size, held_starts_at, contacts(display_name), services(name)")
    .eq("business_id", ctx.businessId)
    .in("status", ["waiting", "offered"])
    .eq("is_test", false)
    .order("created_at")
    .limit(20);
  if (!data?.length) return null;
  return (
    <section aria-labelledby="waitlist-heading" className="rounded-xl border bg-card p-4">
      <h2 id="waitlist-heading" className="flex items-center gap-2 text-sm font-semibold">
        <Hourglass className="size-4 text-muted-foreground" aria-hidden /> Warteliste ({data.length})
      </h2>
      <p className="mt-0.5 text-xs text-muted-foreground">Wird etwas frei, schreibt die Assistentin die erste Person an und hält den Platz 2 Stunden frei.</p>
      <ul className="mt-3 divide-y" aria-label="Warteliste">
        {data.map((e) => (
          <li key={e.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2 text-sm">
            <div className="min-w-0">
              <p className="truncate font-medium">{e.contacts?.display_name || "Unbekannt"}</p>
              <p className="text-xs text-muted-foreground">
                {e.services?.name} · {waitlistPeriodLabel(e.date_from, e.date_to, e.time_of_day as TimeOfDay)}
                {e.party_size > 1 ? ` · ${e.party_size} Personen` : ""}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-xs text-muted-foreground">
                {e.status === "offered" && e.held_starts_at ? `Angeboten: ${formatSlotShort(new Date(e.held_starts_at))}` : "Wartet"}
              </span>
              <RemoveWaitlistButton entryId={e.id} name={e.contacts?.display_name || "Eintrag"} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
