import type { Metadata } from "next";
import Link from "next/link";
import { Bot, CalendarCheck, CalendarDays, Hand, History, Inbox, Megaphone, PiggyBank, Presentation, Receipt, Timer, UserRound, WalletCards, type LucideIcon } from "lucide-react";
import { SavingsForm } from "@/components/dashboard/savings-form";
import { maskName, savings } from "@/domain/kpis";
import { getStudioBilling } from "@/server/billing/budget";
import { createServiceClient } from "@/server/supabase/clients";
import { EmptyState } from "@/components/empty-state";
import { AutoRefresh } from "@/components/inbox/auto-refresh";
import { PageHeader } from "@/components/page-header";
import { formatBerlin, formatSlotLong } from "@/lib/time";
import { cn } from "@/lib/utils";
import { requireStaffPage } from "@/server/auth/context";
import { getOverview } from "@/server/queries/overview";

export const metadata: Metadata = { title: "Übersicht" };

function Metric({ icon: Icon, label, value, hint, href, tone }: { icon: LucideIcon; label: string; value: number | string; hint: string; href: string; tone?: "warn" }) {
  return (
    <Link href={href} className="group rounded-xl border bg-card p-4 shadow-xs transition hover:border-primary/40 hover:shadow-sm">
      <div className="flex items-center justify-between">
        <span className="text-sm text-muted-foreground">{label}</span>
        <span className={cn("grid size-8 place-items-center rounded-lg", tone === "warn" && Number(value) > 0 ? "bg-status-team-required-bg text-status-team-required" : "bg-accent text-accent-foreground")}>
          <Icon className="size-4" aria-hidden />
        </span>
      </div>
      <p className="mt-2 text-3xl font-semibold tabular-nums">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
    </Link>
  );
}

const eur = (v: number) => new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(v);

function formatSeconds(s: number | null) {
  if (s === null) return "–";
  if (s < 60) return `${Math.round(s)} s`;
  return `${Math.round(s / 60)} min`;
}

export default async function UebersichtPage({ searchParams }: PageProps<"/uebersicht">) {
  const ctx = await requireStaffPage();
  const o = await getOverview(ctx);
  const presentation = (await searchParams).praesentation === "1";
  const canEdit = ctx.role === "owner" || ctx.role === "admin";
  const billing = canEdit ? await getStudioBilling(createServiceClient(), ctx.studioId, new Date()) : null;
  const sv = savings(o.kpis.replies30, o.savingsAssumptions.minutesPerReply, o.savingsAssumptions.hourlyRateEur);
  // Präsentationsmodus: keine Namen auf dem Bildschirm
  const names = new Map<string, string>();
  const showName = (n: string) => {
    if (!presentation) return n;
    if (!names.has(n)) names.set(n, maskName(n, names.size));
    return names.get(n)!;
  };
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
      <PageHeader title="Übersicht" description={`${presentation ? "Willkommen" : `Hallo ${ctx.displayName.split(" ")[0]}`} – Stand ${formatBerlin(new Date(), "d. MMMM, HH:mm")} Uhr`} />
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Link
          href={presentation ? "/uebersicht" : "/uebersicht?praesentation=1"}
          className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 hover:bg-muted"
        >
          <Presentation className="size-4" aria-hidden /> {presentation ? "Präsentationsmodus beenden" : "Präsentationsmodus (Namen ausblenden)"}
        </Link>
        {!o.onboardingDone && canEdit && (
          <Link href="/onboarding" className="inline-flex items-center gap-1.5 rounded-full border border-primary/40 bg-primary/5 px-3 py-1">
            Einrichtung fortsetzen
          </Link>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Metric icon={Inbox} label="Neue Anfragen" value={o.metrics.newConversations} hint="neue Gespräche, letzte 7 Tage" href="/nachrichten" />
        <Metric icon={Hand} label="Warten auf Team" value={o.metrics.waiting} hint={`${o.metrics.teamActive} weitere vom Team übernommen`} href="/nachrichten?status=team_required" tone="warn" />
        <Metric icon={CalendarCheck} label="Probetrainings gebucht" value={o.metrics.trialsBooked} hint="neue Buchungen, letzte 7 Tage" href="/kalender" />
        <Metric icon={WalletCards} label="Anmeldungen abgeschlossen" value={o.metrics.completed} hint="bestätigt, letzte 30 Tage" href="/mitgliedschaften?status=completed" />
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Metric
          icon={Bot}
          label="Von der KI gelöst"
          value={o.kpis.aiResolution === null ? "–" : `${o.kpis.aiResolution} %`}
          hint={`${o.kpis.conversations30} Gespräche, ${o.kpis.handoffs30} Übergaben (30 Tage)`}
          href="/nachrichten"
        />
        <Metric icon={Timer} label="Antwortzeit (Median)" value={formatSeconds(o.kpis.medianResponseSeconds)} hint="Kundennachricht bis Antwort der Assistenz" href="/nachrichten" />
        <Metric icon={Megaphone} label="Kampagnen-Nachrichten" value={o.kpis.campaignSends} hint="Reaktivierung/Import, 30 Tage" href="/kampagnen" />
        <Metric
          icon={WalletCards}
          label="Budget verbraucht"
          value={billing ? `${billing.budget.percent.toLocaleString("de-DE")} %` : "–"}
          hint={billing ? `${eur(billing.budget.spentEur)} von ${eur(billing.budget.budgetEur)} im Monat` : "nur für Inhaber·in/Admin"}
          href="/kampagnen"
          tone={billing && billing.budget.percent >= 80 ? "warn" : undefined}
        />
      </div>

      <section className="rounded-xl border bg-card p-4" aria-labelledby="savings">
        <h2 id="savings" className="flex items-center gap-2 font-semibold">
          <PiggyBank className="size-4" aria-hidden /> WhatsApp-Ersparnis (letzte 30 Tage)
        </h2>
        <div className="mt-3 grid gap-4 sm:grid-cols-3">
          <div>
            <p className="text-sm text-muted-foreground">Antworten der Assistenz</p>
            <p className="text-2xl font-semibold tabular-nums">{o.kpis.replies30}</p>
            <p className="text-xs text-muted-foreground">im kostenlosen Service-Fenster von WhatsApp (Antworten auf Kundennachrichten)</p>
          </div>
          <div>
            <p className="text-sm text-muted-foreground">Eingesparte Arbeitszeit</p>
            <p className="text-2xl font-semibold tabular-nums">{sv.hours.toLocaleString("de-DE")} h</p>
            <p className="text-xs text-muted-foreground">Annahme: {o.savingsAssumptions.minutesPerReply.toLocaleString("de-DE")} Minuten je Antwort</p>
          </div>
          <div>
            <p className="text-sm text-muted-foreground">Gegenwert</p>
            <p className="text-2xl font-semibold tabular-nums">{eur(sv.eur)}</p>
            <p className="text-xs text-muted-foreground">Annahme: {eur(o.savingsAssumptions.hourlyRateEur)} je Stunde</p>
          </div>
        </div>
        {canEdit && !presentation && (
          <div className="mt-4 border-t pt-3">
            <SavingsForm minutes={o.savingsAssumptions.minutesPerReply} rate={o.savingsAssumptions.hourlyRateEur} />
          </div>
        )}
      </section>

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
                    <p className="truncate text-sm font-medium">{a.service} · {showName(a.contact)}</p>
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
                      {showName(e.contact)}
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
