import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Info } from "lucide-react";
import { AppointmentBlock } from "@/components/calendar/appointment-block";
import { trainerColor } from "@/components/calendar/trainer-colors";
import { ScheduleEditor } from "@/components/knowledge/schedule-editor";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { layoutLanes } from "@/domain/calendar";
import { computeSlots } from "@/domain/slots";
import { addDaysYmd, berlinHm, berlinToUtc, berlinYmd, formatBerlin, formatRelativeDayLabel, isoWeekday, parseHm, startOfWeekYmd } from "@/lib/time";
import { cn } from "@/lib/utils";
import { requireStaffPage } from "@/server/auth/context";
import { getCalendarWeek } from "@/server/queries/calendar";

export async function generateMetadata(): Promise<Metadata> {
  const ctx = await requireStaffPage();
  return { title: ctx.branch.vocabulary.booking_plural };
}

const DAY_START = 7 * 60;
const DAY_END = 21 * 60;
const ROW_PX = 30; // pro 30 Minuten
const PX_PER_MIN = ROW_PX / 30;
const GRID_HEIGHT = ((DAY_END - DAY_START) / 30) * ROW_PX;
const WEEKDAY_SHORT = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function minutes(hm: string) {
  const { hour, minute } = parseHm(hm);
  return hour * 60 + minute;
}

function clampTop(min: number) {
  return Math.max(0, Math.min(GRID_HEIGHT, (min - DAY_START) * PX_PER_MIN));
}

export default async function TerminePage({ searchParams }: PageProps<"/termine">) {
  const ctx = await requireStaffPage();
  const v = ctx.branch.vocabulary;
  const sp = await searchParams;
  const now = new Date();
  const today = berlinYmd(now);
  const requested = typeof sp.woche === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.woche) ? sp.woche : today;
  const weekStart = startOfWeekYmd(requested);
  const days = Array.from({ length: 7 }, (_, i) => addDaysYmd(weekStart, i));

  const data = await getCalendarWeek(ctx, weekStart);
  const trainerFilter = typeof sp.trainer === "string" && UUID_RE.test(sp.trainer) ? sp.trainer : undefined;
  const shownTrainers = data.trainers.filter((t) => !trainerFilter || t.id === trainerFilter);
  const shownIds = new Set(shownTrainers.map((t) => t.id));
  const appts = data.appointments.filter((a) => shownIds.has(a.trainerId));
  const trainerById = new Map(data.trainers.map((t) => [t.id, t]));

  const canEdit = ctx.role === "owner" || ctx.role === "admin";
  const [{ data: business }, { data: allTrainers }, { data: avail }] = await Promise.all([
    ctx.db.from("businesses").select("booking_lead_minutes").eq("id", ctx.businessId).single(),
    ctx.db.from("trainers").select("id, name, active").eq("business_id", ctx.businessId).order("name"),
    ctx.db.from("trainer_availability").select("id, trainer_id, weekday, start_time, end_time").eq("business_id", ctx.businessId).order("weekday").order("start_time"),
  ]);
  const freeSlots = computeSlots({
    rules: data.rules,
    busy: data.appointments.map((a) => ({ trainerId: a.trainerId, startsAt: new Date(a.startsAt), endsAt: new Date(a.endsAt) })),
    durationMinutes: 30,
    dateFrom: weekStart,
    dateTo: addDaysYmd(weekStart, 6),
    now,
    leadMinutes: business?.booking_lead_minutes ?? 120,
    trainerIds: [...shownIds],
  });
  const freeByDay = new Map<string, number>();
  for (const s of freeSlots) {
    const d = berlinYmd(s.startsAt);
    freeByDay.set(d, (freeByDay.get(d) ?? 0) + 1);
  }

  const link = (params: { woche?: string; trainer?: string }) => {
    const q = new URLSearchParams();
    const w = params.woche ?? weekStart;
    if (w !== startOfWeekYmd(today)) q.set("woche", w);
    const tr = "trainer" in params ? params.trainer : trainerFilter;
    if (tr) q.set("trainer", tr);
    const s = q.toString();
    return `/termine${s ? `?${s}` : ""}`;
  };

  // Mobil: In der laufenden Woche beginnt die Liste mit „Heute“
  const isCurrentWeek = weekStart === startOfWeekYmd(today);
  const mobileDays = isCurrentWeek ? days.filter((d) => d >= today) : days;
  const pastDays = isCurrentWeek ? days.filter((d) => d < today) : [];

  const weekLabel = `${formatBerlin(berlinToUtc(weekStart, "12:00"), "d. MMMM")} – ${formatBerlin(berlinToUtc(addDaysYmd(weekStart, 6), "12:00"), "d. MMMM yyyy")}`;

  return (
    <div className="space-y-5">
      <PageHeader
        title={v.booking_plural}
        description={`Gebuchte ${v.booking_plural} und freie Zeiten deiner ${v.resource_plural}.`}
        actions={
          <div className="flex items-center gap-1">
            <Button variant="outline" size="icon" asChild>
              <Link href={link({ woche: addDaysYmd(weekStart, -7) })} aria-label="Vorherige Woche">
                <ChevronLeft />
              </Link>
            </Button>
            <Button variant="outline" asChild>
              <Link href={link({ woche: startOfWeekYmd(today) })}>Heute</Link>
            </Button>
            <Button variant="outline" size="icon" asChild>
              <Link href={link({ woche: addDaysYmd(weekStart, 7) })} aria-label="Nächste Woche">
                <ChevronRight />
              </Link>
            </Button>
          </div>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm font-medium" aria-live="polite">
          Woche: {weekLabel}
        </p>
        <nav aria-label={`Nach ${v.resource} filtern`} className="flex flex-wrap gap-1.5">
          <Link
            href={link({ trainer: undefined })}
            aria-current={!trainerFilter ? "true" : undefined}
            className={cn("rounded-full border px-3 py-1 text-xs font-medium", !trainerFilter ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted")}
          >
            Alle
          </Link>
          {data.trainers.map((t) => (
            <Link
              key={t.id}
              href={link({ trainer: t.id })}
              aria-current={trainerFilter === t.id ? "true" : undefined}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium",
                trainerFilter === t.id ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted",
              )}
            >
              <span className={cn("size-2 rounded-full", trainerColor(t.color).dot)} aria-hidden />
              {t.name}
            </Link>
          ))}
        </nav>
      </div>

      {/* Desktop/Tablet: Wochenraster */}
      <div className="hidden overflow-x-auto rounded-xl border bg-card md:block">
        <div className="grid min-w-[760px]" style={{ gridTemplateColumns: `3.5rem repeat(7, minmax(0, 1fr))` }}>
          <div className="border-b" />
          {days.map((d, i) => (
            <div key={d} className={cn("border-b border-l px-2 py-2 text-center", d === today && "bg-accent/60")}>
              <div className="text-xs text-muted-foreground">{WEEKDAY_SHORT[i]}</div>
              <div className={cn("text-sm font-semibold", d === today && "text-primary")}>{d.slice(8, 10)}.{d.slice(5, 7)}.</div>
              <div className="mt-0.5 text-[11px] text-muted-foreground">{freeByDay.get(d) ?? 0} freie 30-Min.-Slots</div>
            </div>
          ))}

          <div className="relative" style={{ height: GRID_HEIGHT }}>
            {Array.from({ length: (DAY_END - DAY_START) / 60 + 1 }, (_, i) => (
              <span key={i} className="absolute right-1.5 -translate-y-1/2 text-[10px] text-muted-foreground" style={{ top: i * 2 * ROW_PX }}>
                {String(7 + i).padStart(2, "0")}:00
              </span>
            ))}
          </div>
          {days.map((d) => {
            const wd = isoWeekday(d);
            return (
              <div
                key={d}
                className="relative border-l"
                style={{
                  height: GRID_HEIGHT,
                  backgroundImage: `repeating-linear-gradient(to bottom, transparent 0, transparent ${ROW_PX * 2 - 1}px, var(--border) ${ROW_PX * 2 - 1}px, var(--border) ${ROW_PX * 2}px)`,
                }}
              >
                <div className="absolute inset-0 grid" style={{ gridTemplateColumns: `repeat(${Math.max(shownTrainers.length, 1)}, minmax(0, 1fr))` }}>
                  {shownTrainers.map((t) => {
                    const color = trainerColor(t.color);
                    const rules = data.rules.filter((r) => r.trainerId === t.id && r.weekday === wd);
                    return (
                      <div key={t.id} className="relative">
                        {rules.map((r, i) => {
                          const top = clampTop(minutes(r.start));
                          return (
                            <div
                              key={i}
                              className={cn("absolute inset-x-0", color.band)}
                              style={{ top, height: clampTop(minutes(r.end)) - top }}
                              title={`${t.name}: ${r.start}–${r.end}`}
                            />
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
                {/* Termine über die volle Tagesbreite – nur gleichzeitige Termine teilen sich den Platz */}
                {(() => {
                  const dayAppts = appts.filter((a) => berlinYmd(new Date(a.startsAt)) === d);
                  const spans = dayAppts.map((a) => ({ id: a.id, start: minutes(berlinHm(new Date(a.startsAt))), end: minutes(berlinHm(new Date(a.endsAt))) }));
                  const lanes = layoutLanes(spans);
                  return dayAppts.map((a, i) => {
                    const { start: st, end: en } = spans[i];
                    const { lane, lanes: n } = lanes.get(a.id)!;
                    const t = trainerById.get(a.trainerId)!;
                    const top = clampTop(st);
                    return (
                      <AppointmentBlock
                        key={a.id}
                        appt={a}
                        trainerName={t.name}
                        colorClass={trainerColor(t.color).block}
                        style={{
                          top,
                          height: Math.max(clampTop(en) - top, ROW_PX) - 2,
                          left: `calc(${(lane / n) * 100}% + 2px)`,
                          width: `calc(${100 / n}% - 4px)`,
                        }}
                        short={en - st <= 30}
                      />
                    );
                  });
                })()}
              </div>
            );
          })}
        </div>
      </div>

      {/* Mobil: Tagesliste – in der aktuellen Woche ab „Heute“, frühere Tage eingeklappt */}
      {pastDays.length > 0 && (
        <details className="rounded-xl border bg-card p-3 text-sm md:hidden">
          <summary className="cursor-pointer text-muted-foreground">
            Frühere Tage dieser Woche ({pastDays.length})
          </summary>
          <ul className="mt-2 space-y-1.5">
            {pastDays.map((d) => {
              const dayAppts = appts.filter((a) => berlinYmd(new Date(a.startsAt)) === d);
              return (
                <li key={d}>
                  <span className="font-medium">{formatRelativeDayLabel(d, today)}</span>
                  <span className="text-muted-foreground"> · {dayAppts.length === 1 ? `1 ${v.booking}` : `${dayAppts.length} ${v.booking_plural}`}</span>
                </li>
              );
            })}
          </ul>
        </details>
      )}
      <ol className="space-y-3 md:hidden">
        {mobileDays.map((d) => {
          const wd = isoWeekday(d);
          const dayAppts = appts.filter((a) => berlinYmd(new Date(a.startsAt)) === d);
          const hours = shownTrainers
            .map((t) => ({ t, rules: data.rules.filter((r) => r.trainerId === t.id && r.weekday === wd) }))
            .filter((x) => x.rules.length);
          return (
            <li key={d} className="rounded-xl border bg-card p-3">
              <div className="flex items-baseline justify-between">
                <h2 className={cn("text-sm font-semibold", d === today && "text-primary")}>{formatRelativeDayLabel(d, today)}</h2>
                <span className="text-xs text-muted-foreground">{freeByDay.get(d) ?? 0} freie Slots</span>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {hours.length ? hours.map((x) => `${x.t.name.split(" ")[0]} ${x.rules.map((r) => `${r.start}–${r.end}`).join(", ")}`).join(" · ") : "Keine Arbeitszeiten"}
              </p>
              {dayAppts.length > 0 && (
                <div className="mt-2 space-y-1.5">
                  {dayAppts.map((a) => {
                    const t = trainerById.get(a.trainerId)!;
                    return <AppointmentBlock key={a.id} appt={a} trainerName={t.name} colorClass={trainerColor(t.color).block} compact />;
                  })}
                </div>
              )}
            </li>
          );
        })}
      </ol>

      <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span className="size-3 rounded-sm border bg-emerald-50" aria-hidden /> Arbeitszeit (frei buchbar, sofern nichts gebucht)
        </span>
        <span className="inline-flex items-center gap-1.5" title="Buchungen prüft die Datenbank erneut auf Überschneidungen.">
          <Info className="size-3.5" aria-hidden /> Alle Zeiten in deutscher Zeit.
        </span>
      </div>

      <details className="rounded-xl border bg-card p-4">
        <summary className="cursor-pointer font-semibold">Zeiten der {v.resource_plural}</summary>
        <p className="mt-1 text-sm text-muted-foreground">In diesen Zeiten bucht die Assistentin {v.booking_plural}.</p>
        <div className="mt-3">
          <ScheduleEditor
            canEdit={canEdit}
            trainers={(allTrainers ?? []).map((t) => ({
              id: t.id,
              name: t.name,
              active: t.active,
              slots: (avail ?? [])
                .filter((x) => x.trainer_id === t.id)
                .map((x) => ({ id: x.id, weekday: x.weekday, start: x.start_time.slice(0, 5), end: x.end_time.slice(0, 5) })),
            }))}
          />
        </div>
      </details>
    </div>
  );
}
