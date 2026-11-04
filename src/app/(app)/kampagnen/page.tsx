import type { Metadata } from "next";
import { AlertTriangle, Megaphone, ShieldCheck } from "lucide-react";
import { CampaignActions, CampaignForm, ImportForm, OveragePolicyForm, TemplateForm, TemplateStatusButtons } from "@/components/campaigns/forms";
import { PageHeader } from "@/components/page-header";
import { hasFeature } from "@/domain/pricing";
import { formatBerlin } from "@/lib/time";
import { requireStaffPage } from "@/server/auth/context";
import { getStudioBilling } from "@/server/billing/budget";
import { createServiceClient } from "@/server/supabase/clients";

export const metadata: Metadata = { title: "Kampagnen" };

const eur = (v: number) => v.toLocaleString("de-DE", { style: "currency", currency: "EUR" });

const CAMPAIGN_STATUS: Record<string, string> = {
  draft: "Entwurf",
  running: "läuft",
  paused: "pausiert",
  paused_budget: "pausiert (Budget)",
  completed: "abgeschlossen",
  cancelled: "abgebrochen",
};
const TEMPLATE_STATUS: Record<string, string> = { draft: "Entwurf", submitted: "eingereicht", approved: "freigegeben", rejected: "abgelehnt" };

export default async function KampagnenPage() {
  const ctx = await requireStaffPage();
  const canEdit = ctx.role === "owner" || ctx.role === "admin";
  if (!canEdit) {
    return (
      <div className="space-y-6">
        <PageHeader title="Kampagnen" description="Reaktivierung und Vorlagen." />
        <p className="rounded-lg border bg-muted p-3 text-sm">Nur Inhaber·in oder Admin können Kampagnen verwalten.</p>
      </div>
    );
  }

  // Budget aus Sicht der Abrechnung (alle Kosten des Studios); übrige Daten mit Nutzersitzung (RLS)
  const billing = await getStudioBilling(createServiceClient(), ctx.studioId, new Date());
  const [{ data: templates }, { data: campaigns }, { data: recipients }, { count: consenting }] = await Promise.all([
    ctx.db.from("message_templates").select("id, name, category, body, status").eq("studio_id", ctx.studioId).order("created_at"),
    ctx.db.from("campaigns").select("id, name, kind, status, batch_size, inactive_days, created_at, message_templates(name)").eq("studio_id", ctx.studioId).order("created_at", { ascending: false }).limit(20),
    ctx.db.from("campaign_recipients").select("campaign_id, status").eq("studio_id", ctx.studioId).limit(20_000),
    ctx.db.from("communication_permissions").select("id", { count: "exact", head: true }).eq("studio_id", ctx.studioId).eq("kind", "marketing").eq("status", "granted"),
  ]);
  const stats = new Map<string, Record<string, number>>();
  for (const r of recipients ?? []) {
    const s = stats.get(r.campaign_id) ?? {};
    s[r.status] = (s[r.status] ?? 0) + 1;
    stats.set(r.campaign_id, s);
  }
  const b = billing.budget;
  const allowed = hasFeature(billing.plan, "campaigns");

  return (
    <div className="space-y-6">
      <PageHeader
        title="Kampagnen"
        description="Reaktivierung und Import – nur mit Einwilligung, höchstens eine Nachricht pro Person und Quartal, in kleinen Paketen."
      />

      <div className="grid gap-6 xl:grid-cols-[1fr_360px]">
        <div className="space-y-6">
          <section className="rounded-xl border bg-card p-4">
            <h2 className="mb-3 flex items-center gap-2 font-semibold">
              <Megaphone className="size-4" aria-hidden /> Kampagnen
            </h2>
            <CampaignForm templates={(templates ?? []).map((t) => ({ id: t.id, name: t.name, status: t.status }))} allowed={allowed} />
            {(campaigns ?? []).length > 0 && (
              <ul className="mt-4 divide-y rounded-lg border text-sm">
                {(campaigns ?? []).map((c) => {
                  const s = stats.get(c.id) ?? {};
                  return (
                    <li key={c.id} className="flex flex-wrap items-center gap-3 p-3">
                      <span className="min-w-0 flex-1">
                        <span className="font-medium">{c.name}</span>
                        <span className="ml-2 text-xs text-muted-foreground">
                          {CAMPAIGN_STATUS[c.status] ?? c.status} · Vorlage {c.message_templates?.name} · gesendet {s.sent ?? 0} · offen {s.queued ?? 0} ·
                          übersprungen {s.skipped ?? 0} · Fehler {s.failed ?? 0}
                        </span>
                      </span>
                      <CampaignActions id={c.id} status={c.status} />
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="rounded-xl border bg-card p-4">
            <h2 className="mb-3 font-semibold">WhatsApp-Vorlagen</h2>
            <p className="mb-3 text-xs text-muted-foreground">
              Werbliche Nachrichten außerhalb eines laufenden Gesprächs sind nur mit von Meta freigegebenen Vorlagen möglich.
              „Von Meta freigegeben“ erst markieren, wenn die Vorlage im WhatsApp Manager bestätigt ist.
            </p>
            <TemplateForm />
            {(templates ?? []).length > 0 && (
              <ul className="mt-4 divide-y rounded-lg border text-sm">
                {(templates ?? []).map((t) => (
                  <li key={t.id} className="space-y-1 p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <code className="text-xs">{t.name}</code>
                      <span className="text-xs text-muted-foreground">
                        {t.category === "marketing" ? "Marketing" : "Service"} · {TEMPLATE_STATUS[t.status] ?? t.status}
                      </span>
                      <span className="ml-auto">
                        <TemplateStatusButtons id={t.id} status={t.status} />
                      </span>
                    </div>
                    <p className="whitespace-pre-line text-xs text-muted-foreground">{t.body}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-xl border bg-card p-4">
            <h2 className="mb-3 font-semibold">Kontakte importieren</h2>
            <ImportForm />
          </section>
        </div>

        <aside className="space-y-4">
          <section className="space-y-3 rounded-xl border bg-card p-4 text-sm">
            <h2 className="font-semibold">Tarif & Budget</h2>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
              <dt className="text-muted-foreground">Tarif</dt>
              <dd>{billing.plan ? `${billing.plan.name} (${eur(billing.plan.monthly_price_cents / 100)}/Monat)` : "kein Abo"}</dd>
              <dt className="text-muted-foreground">Inklusiv-Budget</dt>
              <dd>{eur(b.budgetEur)} (WhatsApp + Modell)</dd>
              <dt className="text-muted-foreground">Verbraucht seit {formatBerlin(new Date(`${billing.periodStart}T12:00:00Z`), "d. MMM")}</dt>
              <dd>
                {eur(b.spentEur)} ({b.percent.toLocaleString("de-DE")} %)
              </dd>
            </dl>
            <div className="h-2 overflow-hidden rounded bg-muted" role="progressbar" aria-label="Budgetverbrauch" aria-valuenow={Math.min(100, b.percent)} aria-valuemin={0} aria-valuemax={100}>
              <div className={b.percent >= 100 ? "h-full bg-destructive" : b.percent >= 80 ? "h-full bg-amber-500" : "h-full bg-primary"} style={{ width: `${Math.min(100, b.percent)}%` }} />
            </div>
            {b.thresholds.length > 0 && (
              <p role="alert" className="flex gap-2 rounded-md bg-amber-50 p-2 text-xs text-amber-950">
                <AlertTriangle className="size-4 shrink-0" aria-hidden />
                {b.percent >= 100
                  ? b.marketingAllowed
                    ? `Budget überschritten – Mehrverbrauch ${eur(b.overageEur)} wird abgerechnet.`
                    : "Budget aufgebraucht – Kampagnen sind pausiert. Antworten an Kund·innen laufen weiter."
                  : "80 % des Budgets erreicht."}
              </p>
            )}
            <OveragePolicyForm initial={billing.policy} disabled={!billing.plan} />
          </section>
          <section className="flex gap-2 rounded-xl border bg-card p-4 text-xs text-muted-foreground">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
            <p>
              {consenting ?? 0} Kontakte mit Werbe-Einwilligung. Versand nur mit Einwilligung, nie nach Abmeldung, höchstens einmal pro Quartal
              und Person (von der Datenbank erzwungen). Jede Nachricht enthält einen Abmeldehinweis.
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}
