import type { Metadata } from "next";
import { fillTemplate } from "@/domain/branches";
import { CampaignActions } from "@/components/campaigns/forms";
import { WinbackWizard } from "@/components/campaigns/winback-wizard";
import { PageHeader } from "@/components/page-header";
import { hasFeature } from "@/domain/pricing";
import { formatBerlin } from "@/lib/time";
import { requireStaffPage } from "@/server/auth/context";
import { getBusinessBilling } from "@/server/billing/budget";
import { createServiceClient } from "@/server/supabase/clients";

export async function generateMetadata(): Promise<Metadata> {
  const ctx = await requireStaffPage();
  return { title: `${ctx.branch.vocabulary.customer_plural} zurückholen` };
}

const STATUS: Record<string, string> = {
  draft: "Entwurf",
  running: "läuft",
  paused: "pausiert",
  paused_budget: "pausiert – Budget aufgebraucht",
  completed: "fertig",
  cancelled: "abgebrochen",
};

export default async function ZurueckholenPage() {
  const ctx = await requireStaffPage();
  const canEdit = ctx.role === "owner" || ctx.role === "admin";
  if (!canEdit) {
    return (
      <div className="mx-auto max-w-3xl space-y-6">
        <PageHeader title={`${ctx.branch.vocabulary.customer_plural} zurückholen`} />
        <p className="rounded-lg border bg-muted p-3 text-sm">Diese Aktionen startet die Inhaberin oder ein Admin.</p>
      </div>
    );
  }

  const billing = await getBusinessBilling(createServiceClient(), ctx.businessId, new Date());
  const allowed = hasFeature(billing.plan, "campaigns");
  const [{ data: templates }, { data: campaigns }, { data: recipients }] = await Promise.all([
    ctx.db.from("message_templates").select("id, name, category, body, status").eq("business_id", ctx.businessId).eq("category", "marketing").order("created_at"),
    ctx.db
      .from("campaigns")
      .select("id, name, status, daily_limit, created_at, message_templates(name)")
      .eq("business_id", ctx.businessId)
      .order("created_at", { ascending: false })
      .limit(10),
    ctx.db.from("campaign_recipients").select("campaign_id, status").eq("business_id", ctx.businessId).limit(20_000),
  ]);
  const stats = new Map<string, Record<string, number>>();
  for (const r of recipients ?? []) {
    const s = stats.get(r.campaign_id) ?? {};
    s[r.status] = (s[r.status] ?? 0) + 1;
    stats.set(r.campaign_id, s);
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        title={`${ctx.branch.vocabulary.customer_plural} zurückholen`}
        description={`Schreib ${ctx.branch.vocabulary.customer_plural} an, die länger nicht da waren – nur mit Einwilligung.`}
      />

      {!allowed ? (
        <p className="rounded-xl border bg-card p-5 text-sm">Kunden zurückholen ist im Tarif Pro enthalten. Du kannst unter Einstellungen → Tarif & Budget wechseln.</p>
      ) : (
        <WinbackWizard templates={templates ?? []} exampleName="Anna" defaultBody={fillTemplate(ctx.branch.templates.winback, { business: ctx.businessName })} />
      )}

      {(campaigns ?? []).length > 0 && (
        <section aria-labelledby="past-h" className="space-y-2">
          <h2 id="past-h" className="font-semibold">
            Bisherige Aktionen
          </h2>
          <ul className="divide-y rounded-xl border bg-card">
            {(campaigns ?? []).map((c) => {
              const s = stats.get(c.id) ?? {};
              const total = Object.values(s).reduce((a, b) => a + b, 0);
              return (
                <li key={c.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{c.name}</span>
                    <span className="block text-xs text-muted-foreground">
                      {STATUS[c.status] ?? c.status} · {s.sent ?? 0} von {total} gesendet
                      {c.daily_limit ? ` · ${c.daily_limit} pro Tag` : ""} · {formatBerlin(new Date(c.created_at), "d. MMMM")}
                    </span>
                  </span>
                  <CampaignActions id={c.id} status={c.status} />
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
