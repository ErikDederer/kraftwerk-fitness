import type { Metadata } from "next";
import Link from "next/link";
import { CalendarCheck, CalendarDays, Hand, History, Inbox, Receipt, UserRound, WalletCards, type LucideIcon } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { AutoRefresh } from "@/components/inbox/auto-refresh";
import { PageHeader } from "@/components/page-header";
import { formatBerlin, formatSlotLong } from "@/lib/time";
import { cn } from "@/lib/utils";
import { requireStaffPage } from "@/server/auth/context";
import { getOverview } from "@/server/queries/overview";

export const metadata: Metadata = { title: "Übersicht" };

function Metric({ icon: Icon, label, value, hint, href, tone }: { icon: LucideIcon; label: string; value: number; hint: string; href: string; tone?: "warn" }) {
  return (
    <Link href={href} className="group rounded-xl border bg-card p-4 shadow-xs transition hover:border-primary/40 hover:shadow-sm">
      <div className="flex items-center justify-between">
        <span className="text-sm text-muted-foreground">{label}</span>
        <span className={cn("grid size-8 place-items-center rounded-lg", tone === "warn" && value > 0 ? "bg-status-team-required-bg text-status-team-required" : "bg-accent text-accent-foreground")}>
          <Icon className="size-4" aria-hidden />
        </span>
      </div>
      <p className="mt-2 text-3xl font-semibold tabular-nums">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
    </Link>
  );
}

const eur = (v: number) => new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(v);

export default async function UebersichtPage() {
  const ctx = await requireStaffPage();
  const o = await getOverview(ctx);
  const c = ctx.config.costs;
  const isDemo = ctx.config.isDemo;
  // Demo: klar gekennzeichnete Beispielwerte, wenn keine Preise konfiguriert sind
  const modelPrice = c.modelEurPer1kTokens ?? (isDemo ? 0.0006 : undefined);
  const waPrice = c.whatsappEurPerConversation ?? (isDemo ? 0.1 : undefined);
  const other = c.otherEurPerMonth ?? (isDemo ? 25 : undefined);
  const priceSource = c.modelEurPer1kTokens !== undefined || c.whatsappEurPerConversation !== undefined ? "konfigurierte Preise" : "Beispielwerte";

  return (
    <div className="space-y-6">
      <AutoRefresh intervalMs={15_000} />
      <PageHeader title="Übersicht" description={`Hallo ${ctx.displayName.split(" ")[0]} – Stand ${formatBerlin(new Date(), "d. MMMM, HH:mm")} Uhr`} />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Metric icon={Inbox} label="Neue Anfragen" value={o.metrics.newConversations} hint="neue Gespräche, letzte 7 Tage" href="/nachrichten" />
        <Metric icon={Hand} label="Warten auf Team" value={o.metrics.waiting} hint={`${o.metrics.teamActive} weitere vom Team übernommen`} href="/nachrichten?status=team_required" tone="warn" />
        <Metric icon={CalendarCheck} label="Probetrainings gebucht" value={o.metrics.trialsBooked} hint="neue Buchungen, letzte 7 Tage" href="/kalender" />
        <Metric icon={WalletCards} label="Anmeldungen abgeschlossen" value={o.metrics.completed} hint="bestätigt, letzte 30 Tage" href="/mitgliedschaften?status=completed" />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border bg-card p-4" aria-labelledby="upcoming">
          <h2 id="upcoming" className="flex items-center gap-2 font-semibold">
            <CalendarDays className="size-4" aria-hidden /> Nächste Termine
          </h2>
          {o.upcoming.length === 0 ? (
            <div className="mt-3">
              <EmptyState icon={CalendarDays} title="Keine anstehenden Termine" />
            </div>
          ) : (
            <ul className="mt-3 divide-y">
              {o.upcoming.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{a.service} · {a.contact}</p>
                    <p className="text-xs text-muted-foreground">{formatSlotLong(new Date(a.startsAt))} · {a.trainer}</p>
                  </div>
                  {a.conversationId && (
                    <Link href={`/nachrichten?c=${a.conversationId}`} className="shrink-0 text-xs font-medium text-primary hover:underline">
                      Gespräch
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-xl border bg-card p-4" aria-labelledby="events">
          <h2 id="events" className="flex items-center gap-2 font-semibold">
            <History className="size-4" aria-hidden /> Letzte Ereignisse
          </h2>
          {o.events.length === 0 ? (
            <div className="mt-3">
              <EmptyState icon={History} title="Noch keine Ereignisse" />
            </div>
          ) : (
            <ul className="mt-3 space-y-2.5">
              {o.events.map((e) => (
                <li key={e.id} className="flex gap-2.5 text-sm">
                  <UserRound className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <div className="min-w-0">
                    <Link href={`/nachrichten?c=${e.conversationId}`} className="font-medium hover:underline">
                      {e.contact}
                    </Link>
                    <span className="text-muted-foreground"> – {e.body}</span>
                    <p className="text-xs text-muted-foreground">{formatBerlin(new Date(e.createdAt), "dd.MM. HH:mm")}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="rounded-xl border bg-card p-4" aria-labelledby="costs">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="costs" className="flex items-center gap-2 font-semibold">
            <Receipt className="size-4" aria-hidden /> Betriebskosten (letzte 30 Tage)
          </h2>
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-950">
            {isDemo ? "Beispielrechnung – keine echten Kosten" : `Schätzung (${priceSource})`}
          </span>
        </div>
        <div className="mt-3 grid gap-4 sm:grid-cols-3">
          <div>
            <p className="text-sm text-muted-foreground">Sprachmodell</p>
            <p className="text-xl font-semibold tabular-nums">{modelPrice !== undefined ? eur((o.usage.modelTokens / 1000) * modelPrice) : "—"}</p>
            <p className="text-xs text-muted-foreground">
              {o.usage.modelCalls} Aufrufe, {o.usage.modelTokens.toLocaleString("de-DE")} Tokens
              {ctx.config.assistant.provider === "mock" && " (Demo ohne externes Modell: 0)"}
            </p>
          </div>
          <div>
            <p className="text-sm text-muted-foreground">WhatsApp</p>
            <p className="text-xl font-semibold tabular-nums">{waPrice !== undefined ? eur(o.usage.whatsappOutbound * waPrice) : "—"}</p>
            <p className="text-xs text-muted-foreground">
              {o.usage.whatsappOutbound} ausgehende / {o.usage.whatsappInbound} eingehende Nachrichten. Grobe Annahme je Nachricht –
              keine Meta-Abrechnung (Meta berechnet nach eigenen Kategorien und Regeln).
            </p>
          </div>
          <div>
            <p className="text-sm text-muted-foreground">Sonstiges (Hosting, Datenbank)</p>
            <p className="text-xl font-semibold tabular-nums">{other !== undefined ? eur(other) : "—"}</p>
            <p className="text-xs text-muted-foreground">Pauschal je Monat {c.otherEurPerMonth === undefined ? "(Beispielwert)" : "(konfiguriert)"}</p>
          </div>
        </div>
      </section>
    </div>
  );
}
