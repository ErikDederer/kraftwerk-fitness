import Link from "next/link";
import { BedDouble, ChevronLeft, ChevronRight } from "lucide-react";
import { resourceColor } from "@/components/calendar/resource-colors";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { daysBetween, formatStay, isDayRental } from "@/domain/stays";
import { addDaysYmd, berlinToUtc, berlinYmd, formatBerlin, isoWeekday } from "@/lib/time";
import { cn } from "@/lib/utils";
import type { StaffContext } from "@/server/auth/context";
import { getOccupancy } from "@/server/queries/calendar";
import { StayBar, type StayBarData } from "./stay-bar";

const DAYS = 14;
const WD = ["", "Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];

/**
 * Belegungsplan für Betriebe mit Aufenthalten/Mieten (Hotel, Ferienwohnung, Camping, Verleih):
 * Zeilen = Einheiten, Spalten = 14 Tage. Übernachtungen laufen von der Mitte des Anreisetags bis zur Mitte
 * des Abreisetags (am Abreisetag kann neu belegt werden), Tagesmieten über ganze Tage.
 * Mobil: Liste der Aufenthalte statt Raster.
 */
export async function OccupancyView({ ctx, from }: { ctx: StaffContext; from: string | null }) {
  const v = ctx.branch.vocabulary;
  const today = berlinYmd(new Date());
  const start = from ?? today;
  const days = Array.from({ length: DAYS }, (_, i) => addDaysYmd(start, i));
  const data = await getOccupancy(ctx, start, DAYS);
  const nameOf = new Map(data.resources.map((r) => [r.id, r]));

  const stays = data.bookings
    .filter((b) => nameOf.has(b.resourceId))
    .map((b) => {
      const r = nameOf.get(b.resourceId)!;
      const fromYmd = berlinYmd(new Date(b.startsAt));
      const toYmd = berlinYmd(new Date(b.endsAt));
      const rental = isDayRental(r.kind);
      // Position im Raster in Tagen ab `start` (kann vor dem ersten bzw. nach dem letzten Tag liegen)
      const a = daysBetween(start, fromYmd) + (rental ? 0 : 0.5);
      const z = daysBetween(start, toYmd) + (rental ? 1 : 0.5);
      const bar: StayBarData = {
        id: b.id,
        contactName: b.contactName,
        resourceName: r.name,
        period: formatStay(r.kind, fromYmd, toYmd),
        partySize: b.partySize,
        isTest: b.isTest,
        createdBy: b.createdBy,
        conversationId: b.conversationId,
      };
      return { bar, resourceId: b.resourceId, a: Math.max(0, a), z: Math.min(DAYS, z), fromYmd, toYmd, color: resourceColor(r.color).block };
    })
    .filter((s) => s.z > s.a);

  // Heute belegt: echte Aufenthalte, die den heutigen Tag berühren
  const occupiedToday = new Set(stays.filter((s) => !s.bar.isTest && s.fromYmd <= today && s.toYmd >= today).map((s) => s.resourceId)).size;
  const link = (ymd: string) => (ymd === today ? "/termine" : `/termine?ab=${ymd}`);
  const rangeLabel = `${formatBerlin(berlinToUtc(start, "12:00"), "d. MMMM")} – ${formatBerlin(berlinToUtc(addDaysYmd(start, DAYS - 1), "12:00"), "d. MMMM yyyy")}`;

  return (
    <div className="space-y-5">
      <PageHeader
        title={v.booking_plural}
        description={`Belegungsplan deiner ${v.resource_plural} – gebucht im Chat oder vom Team.`}
        actions={
          <div className="flex items-center gap-1">
            <Button variant="outline" size="icon" asChild>
              <Link href={link(addDaysYmd(start, -DAYS))} aria-label="Frühere 14 Tage">
                <ChevronLeft />
              </Link>
            </Button>
            <Button variant="outline" asChild>
              <Link href="/termine">Heute</Link>
            </Button>
            <Button variant="outline" size="icon" asChild>
              <Link href={link(addDaysYmd(start, DAYS))} aria-label="Nächste 14 Tage">
                <ChevronRight />
              </Link>
            </Button>
          </div>
        }
      />

      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-medium" aria-live="polite">
          {rangeLabel}
        </p>
        {data.resources.length > 0 && (
          <p className="text-sm text-muted-foreground">
            Heute belegt: {occupiedToday} von {data.resources.length}
          </p>
        )}
      </div>

      {data.resources.length === 0 ? (
        <EmptyState icon={BedDouble} title={`Noch keine ${v.resource_plural} angelegt`}>
          <p>Leg an, was gebucht werden kann – dann kann die Assistentin freie Zeiträume nennen.</p>
          <Button asChild size="sm" className="mt-4">
            <Link href="/ressourcen">{v.resource_plural} anlegen</Link>
          </Button>
        </EmptyState>
      ) : (
        <>
          {/* Desktop/Tablet: Raster */}
          <div className="hidden overflow-x-auto rounded-xl border bg-card focus-visible:outline-2 focus-visible:outline-ring md:block" role="table" aria-label="Belegungsplan" tabIndex={0}>
            <div className="min-w-[820px]">
              <div className="grid border-b" style={{ gridTemplateColumns: `11rem repeat(${DAYS}, minmax(0, 1fr))` }} role="row">
                <div className="px-3 py-2 text-xs font-medium text-muted-foreground" role="columnheader">
                  {v.resource}
                </div>
                {days.map((d) => {
                  const wd = isoWeekday(d);
                  return (
                    <div key={d} role="columnheader" className={cn("border-l px-1 py-2 text-center", d === today && "bg-accent/60", wd >= 6 && d !== today && "bg-muted/50")}>
                      <div className="text-[11px] text-muted-foreground">{WD[wd]}</div>
                      <div className={cn("text-xs font-semibold tabular-nums", d === today && "text-primary")}>
                        {d.slice(8, 10)}.{d.slice(5, 7)}.
                      </div>
                    </div>
                  );
                })}
              </div>
              {data.resources.map((r) => (
                <div key={r.id} className="grid border-b last:border-0" style={{ gridTemplateColumns: `11rem minmax(0, 1fr)` }} role="row">
                  <div className="flex min-w-0 flex-col justify-center px-3 py-2" role="rowheader">
                    <span className="truncate text-sm font-medium">{r.name}</span>
                    {r.capacity > 1 && <span className="text-[11px] text-muted-foreground">bis {r.capacity} Personen</span>}
                  </div>
                  <div
                    role="cell"
                    className="relative h-12"
                    style={{
                      backgroundImage: `repeating-linear-gradient(to right, var(--border) 0, var(--border) 1px, transparent 1px, transparent ${100 / DAYS}%)`,
                    }}
                  >
                    {stays
                      .filter((s) => s.resourceId === r.id)
                      .map((s) => (
                        <StayBar
                          key={s.bar.id}
                          stay={s.bar}
                          variant="bar"
                          colorClass={s.color}
                          style={{ left: `calc(${(s.a / DAYS) * 100}% + 2px)`, width: `calc(${((s.z - s.a) / DAYS) * 100}% - 4px)` }}
                        />
                      ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Mobil: Liste */}
          <section aria-label={`${v.booking_plural} im Zeitraum`} className="rounded-xl border bg-card md:hidden">
            {stays.length === 0 ? (
              <p className="px-4 py-6 text-sm text-muted-foreground">In diesen 14 Tagen ist noch nichts gebucht.</p>
            ) : (
              <ul className="divide-y">
                {stays.map((s) => (
                  <li key={s.bar.id}>
                    <StayBar stay={s.bar} variant="row" colorClass={s.color} />
                  </li>
                ))}
              </ul>
            )}
          </section>

          {stays.length === 0 && (
            <p className="hidden text-sm text-muted-foreground md:block">
              In diesen 14 Tagen ist noch nichts gebucht. Probier es im <Link href="/assistentin" className="font-medium text-primary hover:underline">Testchat</Link> aus.
            </p>
          )}
        </>
      )}
      <p className="text-sm text-muted-foreground">
        {v.resource_plural} pflegst du unter{" "}
        <Link href="/ressourcen" className="font-medium text-primary hover:underline">
          {v.resource_plural}
        </Link>
        .
      </p>
    </div>
  );
}
