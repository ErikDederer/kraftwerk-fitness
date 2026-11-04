import type { Metadata } from "next";
import Link from "next/link";
import { Info, WalletCards } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { MembershipRowActions } from "@/components/membership/row-actions";
import { SimulateDayButton } from "@/components/membership/simulate-day-button";
import { PageHeader } from "@/components/page-header";
import { Pill } from "@/components/status-badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FOLLOWUP_LABELS, MEMBERSHIP_LABELS, MEMBERSHIP_STYLES, type MembershipStatus } from "@/domain/labels";
import { addDaysYmd, berlinToUtc, berlinYmd, formatDateTime } from "@/lib/time";
import { cn } from "@/lib/utils";
import { requireStaffPage } from "@/server/auth/context";
import { listMemberships } from "@/server/queries/membership";

export const metadata: Metadata = { title: "Mitgliedschaften" };

const FILTERS: (MembershipStatus | "all")[] = ["all", "sent", "unknown", "completed"];

export default async function MitgliedschaftenPage({ searchParams }: PageProps<"/mitgliedschaften">) {
  const ctx = await requireStaffPage();
  const sp = await searchParams;
  const filter = FILTERS.includes(sp.status as MembershipStatus) ? (sp.status as MembershipStatus) : "all";
  const days = sp.tage === "30" ? 30 : undefined;
  const all = await listMemberships(ctx);
  // Gleicher Zeitraum wie auf der Startseite: abgeschlossen in den letzten 30 Tagen (Berliner Kalendertage)
  const since = days ? berlinToUtc(addDaysYmd(berlinYmd(new Date()), -(days - 1)), "00:00").getTime() : undefined;
  const rows = since === undefined ? all : all.filter((r) => r.completedAt && new Date(r.completedAt).getTime() >= since);
  const shown = filter === "all" ? rows : rows.filter((r) => r.status === filter);
  const counts = Object.fromEntries(FILTERS.map((f) => [f, f === "all" ? rows.length : rows.filter((r) => r.status === f).length]));

  return (
    <div className="space-y-5">
      <PageHeader
        title="Mitgliedschaften"
        description="Anmeldelinks und Abschlussstatus. Ein gesendeter oder geöffneter Link bedeutet keinen Abschluss."
        actions={ctx.config.isDemo ? <SimulateDayButton /> : undefined}
      />

      {ctx.config.isDemo && (
        <div className="flex gap-2 rounded-xl border bg-card p-3 text-sm text-muted-foreground">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p>
            „24 Stunden simulieren“ verarbeitet fällige Erinnerungen so, als wäre ein Tag vergangen. Vor dem Versand werden
            Einwilligung, Abmeldung, Abschlussstatus, Gesprächsstatus und eine bereits gesendete Erinnerung erneut geprüft –
            wiederholtes Drücken sendet nichts doppelt.
          </p>
        </div>
      )}

      {days && (
        <p className="text-sm text-muted-foreground">
          Zeitraum: abgeschlossen in den letzten {days} Tagen ·{" "}
          <Link href="/mitgliedschaften" className="font-medium text-primary hover:underline">
            alle anzeigen
          </Link>
        </p>
      )}
      <nav aria-label="Nach Status filtern" className="flex flex-wrap gap-1.5">
        {FILTERS.map((f) => (
          <Link
            key={f}
            href={`/mitgliedschaften?${new URLSearchParams({ ...(f === "all" ? {} : { status: f }), ...(days ? { tage: String(days) } : {}) })}`}
            aria-current={filter === f ? "true" : undefined}
            className={cn("rounded-full border px-3 py-1 text-xs font-medium", filter === f ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted")}
          >
            {f === "all" ? "Alle" : MEMBERSHIP_LABELS[f]} ({counts[f]})
          </Link>
        ))}
      </nav>

      {shown.length === 0 ? (
        <EmptyState icon={WalletCards} title="Keine Einträge">
          Sobald die Assistenz einen Anmeldelink sendet, erscheint der Kontakt hier.
        </EmptyState>
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Kontakt</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="hidden md:table-cell">Link gesendet</TableHead>
                <TableHead className="hidden lg:table-cell">Geöffnet</TableHead>
                <TableHead className="hidden md:table-cell">Abgeschlossen</TableHead>
                <TableHead>Erinnerung</TableHead>
                <TableHead className="text-right">
                  <span className="sr-only">Aktionen</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((r) => {
                const paused = r.reminder?.status === "scheduled" && (r.conversationStatus === "team_required" || r.conversationStatus === "team_active");
                return (
                  <TableRow key={r.id}>
                    <TableCell className="font-medium">
                      {r.conversationId ? (
                        <Link href={`/nachrichten?c=${r.conversationId}`} className="hover:underline">
                          {r.contactName}
                        </Link>
                      ) : (
                        r.contactName
                      )}
                    </TableCell>
                    <TableCell>
                      <Pill className={MEMBERSHIP_STYLES[r.status]}>{MEMBERSHIP_LABELS[r.status]}</Pill>
                    </TableCell>
                    <TableCell className="hidden text-xs md:table-cell">{r.linkSentAt ? formatDateTime(r.linkSentAt) : "—"}</TableCell>
                    <TableCell className="hidden text-xs lg:table-cell">{r.openedAt ? formatDateTime(r.openedAt) : "—"}</TableCell>
                    <TableCell className="hidden text-xs md:table-cell">{r.completedAt ? formatDateTime(r.completedAt) : "—"}</TableCell>
                    <TableCell className="text-xs">
                      {r.reminder ? (
                        <>
                          <span className="font-medium">{paused ? "Pausiert" : FOLLOWUP_LABELS[r.reminder.status as keyof typeof FOLLOWUP_LABELS]}</span>
                          <span className="block max-w-56 truncate text-muted-foreground" title={r.reminder.reason ?? undefined}>
                            {r.reminder.status === "scheduled" ? `fällig ${formatDateTime(r.reminder.dueAt)}` : (r.reminder.reason ?? "")}
                          </span>
                        </>
                      ) : (
                        <span className="text-muted-foreground">Keine</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <MembershipRowActions id={r.id} token={r.token} status={r.status} isDemo={ctx.config.isDemo} />
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
