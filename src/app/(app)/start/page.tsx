import { setPresentationMode } from "@/server/auth/actions";
import { presentationMode } from "@/server/presentation";
import type { Metadata } from "next";
import Link from "next/link";
import { CalendarCheck, CalendarDays, ChevronRight, Circle, CircleCheck, ClipboardList, Hand, History, Inbox, Link2, PiggyBank, Presentation, Receipt, UserRound, type LucideIcon } from "lucide-react";
import { CostComparison } from "@/components/dashboard/cost-comparison";
import { SavingsCard } from "@/components/dashboard/savings-card";
import { EmptyState } from "@/components/empty-state";
import { AutoRefresh } from "@/components/inbox/auto-refresh";
import { PageHeader } from "@/components/page-header";
import { DEFAULT_WHATSAPP_PRICES, monthProjection, savings, whatsappSavings } from "@/domain/kpis";
import { berlinYmd, formatBerlin, formatSlotLong } from "@/lib/time";
import { cn } from "@/lib/utils";
import { requireStaffPage } from "@/server/auth/context";
import { getBusinessBilling } from "@/server/billing/budget";
import { getChannelState } from "@/server/chatwoot/channels";
import { getBookingLinksSent7, getInquiryCounts } from "@/server/queries/inquiries";
import { getAttention, getOverview, getSetupChecklist } from "@/server/queries/overview";
import { createServiceClient } from "@/server/supabase/clients";

export const metadata: Metadata = { title: "Start" };

const eur = (v: number) => new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(v);

function Metric({ icon: Icon, label, value, hint, href, warn }: { icon: LucideIcon; label: string; value: number | string; hint: string; href: string; warn?: boolean }) {
  return (
    <Link href={href} className="group rounded-xl border bg-card p-4 transition hover:border-primary/40">
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Icon className={cn("size-4", warn && "text-status-team-required")} aria-hidden />
        {label}
      </div>
      <p className="mt-2 text-3xl font-semibold tabular-nums">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
    </Link>
  );
}

function Detail({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div>
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="text-xl font-semibold tabular-nums">{value}</p>
      <p className="text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}

function formatSeconds(s: number | null) {
  if (s === null) return "–";
  if (s < 60) return `${Math.round(s)} s`;
  return `${Math.round(s / 60)} min`;
}

export default async function StartPage({ searchParams }: PageProps<"/start">) {
  const ctx = await requireStaffPage();
  const v = ctx.branch.vocabulary;
  void searchParams;
  // Präsentationsmodus gilt für die ganze App (Cookie); Namen blenden bereits die Abfragen aus
  const presentation = await presentationMode();
  const canEdit = ctx.role === "owner" || ctx.role === "admin";
  const [o, attention, billing, channels] = await Promise.all([
    getOverview(ctx),
    getAttention(ctx),
    canEdit ? getBusinessBilling(createServiceClient(), ctx.businessId, new Date()) : Promise.resolve(null),
    canEdit ? getChannelState(createServiceClient(), ctx.config, ctx.businessId) : Promise.resolve(null),
  ]);
  const checklist = canEdit && channels ? await getSetupChecklist(ctx, channels.connected.length) : [];
  // Zweite Kennzahl je nach Art des Betriebs: Buchungen, Anfragen (ohne Kalender) oder gesendete Buchungslinks
  const isLead = ctx.branch.booking_model === "lead";
  const [inquiryCounts, linksSent] = await Promise.all([
    isLead ? getInquiryCounts(ctx) : Promise.resolve(null),
    !isLead && ctx.externalBookingUrl ? getBookingLinksSent7(ctx) : Promise.resolve(null),
  ]);
  const openItems = checklist.filter((c) => !c.done).length;
  const prices = ctx.config.costs.whatsapp ?? DEFAULT_WHATSAPP_PRICES;
  const saved =
    savings(o.month.replies, o.savingsAssumptions.minutesPerReply, o.savingsAssumptions.hourlyRateEur).eur +
    whatsappSavings(o.month.channels, prices).savedEur;
  const since = formatBerlin(new Date(`${o.month.periodStart}T12:00:00Z`), "d. MMMM");
  const showName = (n: string) => n;
  // Budget-Hinweis gehört zu „Braucht deine Aufmerksamkeit“, wenn 80 % erreicht sind
  const items = [...attention];
  if (billing && billing.budget.percent >= 80 && items.length < 5) {
    items.push({
      id: "budget",
      title: billing.budget.percent >= 100 ? "Budget aufgebraucht" : `${billing.budget.percent.toLocaleString("de-DE")} % des Budgets verbraucht`,
      detail: billing.budget.marketingAllowed ? "Antworten an Kund·innen laufen immer weiter." : "Werbe-Nachrichten sind pausiert. Antworten laufen weiter.",
      href: "/einstellungen#tarif",
      tone: "warn",
    });
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <AutoRefresh intervalMs={15_000} />
      <PageHeader
        title="Start"
        description={`${presentation ? "Willkommen" : `Hallo ${ctx.displayName.split(" ")[0]}`} – das ist heute wichtig.`}
        actions={
          <form action={setPresentationMode}>
            <input type="hidden" name="on" value={presentation ? "0" : "1"} />
            <input type="hidden" name="next" value="/start" />
            <button type="submit" className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm text-muted-foreground hover:bg-muted hover:text-foreground">
              <Presentation className="size-4" aria-hidden /> {presentation ? "Präsentationsmodus beenden" : "Präsentationsmodus (Namen ausblenden)"}
            </button>
          </form>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Metric icon={Inbox} label={isLead ? "Neue Gespräche" : "Neue Anfragen"} value={o.metrics.newConversations} hint="letzte 7 Tage" href="/gespraeche" />
        {inquiryCounts ? (
          <Metric
            icon={ClipboardList}
            label="Neue Anfragen"
            value={inquiryCounts.created7}
            hint={inquiryCounts.open ? `${inquiryCounts.open} noch offen` : "letzte 7 Tage"}
            href="/termine"
            warn={inquiryCounts.open > 0}
          />
        ) : linksSent !== null ? (
          <Metric icon={Link2} label="Buchungslink gesendet" value={linksSent} hint="letzte 7 Tage" href="/termine" />
        ) : (
          <Metric icon={CalendarCheck} label={v.booking_plural === "Buchungen" ? "Neue Buchungen" : `Gebuchte ${v.booking_plural}`} value={o.metrics.booked7} hint="letzte 7 Tage" href="/termine" />
        )}
        <Metric
          icon={Hand}
          label="Wartet auf dich"
          value={o.metrics.waiting}
          hint={o.metrics.teamActive ? `${o.metrics.teamActive} weitere beim Team` : "Gespräche für dein Team"}
          href="/gespraeche?status=team_required"
          warn={o.metrics.waiting > 0}
        />
        <Metric
          icon={PiggyBank}
          label="Ersparnis"
          value={eur(saved)}
          hint={`seit ${since} · hochgerechnet ${eur(monthProjection(saved, o.month.periodStart, berlinYmd(new Date())).projectedEur)} im Monat`}
          href="#details"
        />
      </div>

      {openItems > 0 && !presentation && (
        <section aria-labelledby="setup-h" className="rounded-xl border bg-card p-4">
          <div className="flex items-baseline justify-between gap-2">
            <h2 id="setup-h" className="font-semibold">
              Noch offen
            </h2>
            <span className="text-sm text-muted-foreground">
              {checklist.length - openItems} von {checklist.length} erledigt
            </span>
          </div>
          <ul className="mt-2 space-y-1">
            {checklist.map((c) => (
              <li key={c.id}>
                {c.done ? (
                  <span className="flex items-center gap-2 py-1 text-sm text-muted-foreground line-through">
                    <CircleCheck className="size-4 text-status-ai" aria-label="erledigt" /> {c.label}
                  </span>
                ) : (
                  <Link href={c.href} className="flex items-center gap-2 py-1 text-sm font-medium hover:underline">
                    <Circle className="size-4 text-muted-foreground" aria-hidden /> {c.label}
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="attention" className="rounded-xl border bg-card">
        <h2 id="attention" className="border-b px-4 py-3 font-semibold">
          Braucht deine Aufmerksamkeit
        </h2>
        {items.length === 0 ? (
          <p className="px-4 py-6 text-sm text-muted-foreground">Alles erledigt. Die Assistentin kümmert sich um neue Anfragen.</p>
        ) : (
          <ul className="divide-y">
            {items.map((a) => (
              <li key={a.id}>
                <Link href={a.href} className="flex items-center gap-3 px-4 py-3 hover:bg-muted/50">
                  <span className={cn("size-2 shrink-0 rounded-full", a.tone === "warn" ? "bg-status-team-required" : "bg-status-team-active")} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{a.name ? `${showName(a.name)} ${a.title}` : a.title}</span>
                    <span className="block truncate text-xs text-muted-foreground">{a.detail}</span>
                  </span>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <details id="details" className="group space-y-6">
        <summary className="cursor-pointer list-none text-sm font-medium text-primary hover:underline">
          <span className="group-open:hidden">Mehr Details</span>
          <span className="hidden group-open:inline">Weniger Details</span>
        </summary>

        <div className="mt-4 space-y-6">
          <section className="grid gap-4 rounded-xl border bg-card p-4 sm:grid-cols-2 lg:grid-cols-4" aria-label="Weitere Kennzahlen">
            <Detail
              label="Von der KI gelöst"
              value={o.kpis.aiResolution === null ? "–" : `${o.kpis.aiResolution} %`}
              hint={`${o.kpis.conversations30} Gespräche, ${o.kpis.handoffs30} Übergaben · 30 Tage`}
            />
            <Detail label="Antwortzeit (Median)" value={formatSeconds(o.kpis.medianResponseSeconds)} hint="bis zur Antwort der Assistentin · 30 Tage" />
            <Detail label="Anmeldungen abgeschlossen" value={String(o.metrics.completed)} hint="bestätigt · 30 Tage" />
            <Detail
              label="Budget verbraucht"
              value={billing ? `${billing.budget.percent.toLocaleString("de-DE")} %` : "–"}
              hint={billing ? `${eur(billing.budget.spentEur)} von ${eur(billing.budget.budgetEur)} seit ${since}` : "nur für Inhaber·in/Admin"}
            />
          </section>
          <p className="-mt-4 text-xs">
            <Link href="/kontakte?status=completed&tage=30" className="text-primary hover:underline">
              Abgeschlossene Anmeldungen ansehen
            </Link>
          </p>

          <SavingsCard
            periodStart={o.month.periodStart}
            replies={o.month.replies}
            channels={o.month.channels}
            prices={prices}
            minutesPerReply={o.savingsAssumptions.minutesPerReply}
            hourlyRateEur={o.savingsAssumptions.hourlyRateEur}
            canEdit={canEdit && !presentation}
          />

          <CostComparison
            comparisonEur={o.savingsAssumptions.comparisonMonthlyEur}
            planName={billing?.plan?.name ?? null}
            planPriceEur={billing?.plan ? billing.plan.monthly_price_cents / 100 : null}
            canEdit={canEdit && !presentation}
          />

          <div className="grid gap-6 lg:grid-cols-2">
            <section className="rounded-xl border bg-card p-4" aria-labelledby="upcoming">
              <h2 id="upcoming" className="flex items-center gap-2 font-semibold">
                <CalendarDays className="size-4" aria-hidden /> Kommende {v.booking_plural}
              </h2>
              {o.upcoming.length === 0 ? (
                <div className="mt-3">
                  <EmptyState icon={CalendarDays} title={`Keine anstehenden ${v.booking_plural}`}>
                    Lege unter {v.booking_plural} die Zeiten deiner {v.resource_plural} fest – dann bucht die Assistentin selbst.
                  </EmptyState>
                </div>
              ) : (
                <ul className="mt-3 divide-y">
                  {o.upcoming.map((a) => (
                    <li key={a.id} className="flex items-center justify-between gap-3 py-2.5">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">
                          {a.service} · {showName(a.contact)}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {formatSlotLong(new Date(a.startsAt))} · {a.resource}
                        </p>
                      </div>
                      {a.conversationId && (
                        <Link href={`/gespraeche?c=${a.conversationId}`} className="shrink-0 text-xs font-medium text-primary hover:underline">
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
                  <EmptyState icon={History} title="Noch keine Ereignisse">
                    Probier deine Assistentin im Testchat aus.
                  </EmptyState>
                </div>
              ) : (
                <ul className="mt-3 space-y-2.5">
                  {o.events.map((e) => (
                    <li key={e.id} className="flex gap-2.5 text-sm">
                      <UserRound className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                      <div className="min-w-0">
                        <Link href={`/gespraeche?c=${e.conversationId}`} className="font-medium hover:underline">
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

          {billing && (
            <section className="rounded-xl border bg-card p-4" aria-labelledby="costs">
              <h2 id="costs" className="flex items-center gap-2 font-semibold">
                <Receipt className="size-4" aria-hidden /> Verbrauch seit {since}
                {ctx.config.isDemo && <span className="text-xs font-normal text-muted-foreground">(Beispielwerte)</span>}
              </h2>
              <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Detail label="Assistentin (Sprachmodell)" value={eur(billing.breakdown.modelEur)} hint={`${billing.breakdown.modelCalls} Modellaufrufe`} />
                <Detail label="WhatsApp-Werbung" value={eur(billing.breakdown.marketingEur)} hint={`${billing.breakdown.marketingMessages} Vorlagen-Nachrichten`} />
                <Detail label="WhatsApp-Service" value={eur(billing.breakdown.serviceEur)} hint="Antworten auf Kundennachrichten" />
                <Detail label="Summe (zählt aufs Budget)" value={eur(billing.budget.spentEur)} hint={`von ${eur(billing.budget.budgetEur)} inklusive`} />
              </div>
            </section>
          )}
        </div>
      </details>
    </div>
  );
}
