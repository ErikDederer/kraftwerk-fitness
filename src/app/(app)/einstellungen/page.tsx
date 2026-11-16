import { DepositConnect } from "@/components/connections/deposit-connect";
import { DepositSettings } from "@/components/connections/deposit-settings";
import type { Metadata } from "next";
import { AlertTriangle } from "lucide-react";
import { OveragePolicyForm } from "@/components/campaigns/forms";
import { ChannelCards } from "@/components/channels/channel-cards";
import { ChatwootLinkForm } from "@/components/channels/chatwoot-link-form";
import { McpTokens } from "@/components/channels/mcp-tokens";
import { ModelProviderForm } from "@/components/knowledge/model-provider-form";
import { ProfileForm } from "@/components/knowledge/profile-form";
import { BillingStep } from "@/components/onboarding/steps";
import { CalendarFeeds } from "@/components/connections/calendar-feeds";
import { ConnectionActions } from "@/components/connections/connection-actions";
import { ConnectionsList } from "@/components/connections/connections-list";
import { LeadContactSetting } from "@/components/connections/lead-contact-setting";
import { MetaConnect } from "@/components/connections/meta-connect";
import { WeeklyReportToggle } from "@/components/connections/weekly-report-toggle";
import { PageHeader } from "@/components/page-header";
import { AccountCard } from "@/components/settings/account-card";
import { DataCard } from "@/components/settings/data-card";
import { MfaCard } from "@/components/settings/mfa-card";
import { OpeningHoursCard } from "@/components/settings/opening-hours-card";
import { SettingsTabs } from "@/components/settings/settings-tabs";
import { RetentionForm } from "@/components/privacy/retention-form";
import { TeamManager } from "@/components/team/team-manager";
import { formatBerlin } from "@/lib/time";
import { ROLE_LABELS, requireStaffPage, type StaffRole } from "@/server/auth/context";
import { getBusinessBilling } from "@/server/billing/budget";
import { getChannelState } from "@/server/chatwoot/channels";
import { getConnectorOverview } from "@/server/connectors/registry";
import { createServiceClient } from "@/server/supabase/clients";
import { openDeletion } from "@/server/account/business-deletion";
import { publicDemoBlock } from "@/server/demo/public-demo";

export const metadata: Metadata = { title: "Einstellungen" };

const eur = (v: number) => v.toLocaleString("de-DE", { style: "currency", currency: "EUR" });

function Card({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="scroll-mt-20 rounded-xl border bg-card p-5">
      <h2 id={`${id}-h`} className="mb-3 font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

/** Rückmeldung nach dem Verbinden eines Kontos – ein Satz, bei Problemen mit Lösung. */
const CONNECTION_NOTICES: Record<string, { ok: boolean; text: string }> = {
  verbunden: { ok: true, text: "Verbunden. Belegte Zeiten aus deinem Kalender werden ab jetzt nicht mehr angeboten; neue Buchungen erscheinen dort innerhalb weniger Minuten." },
  abgebrochen: { ok: false, text: "Die Verbindung wurde abgebrochen. Klick auf „Verbinden“, um es noch einmal zu versuchen." },
  ungueltig: { ok: false, text: "Die Anfrage ist abgelaufen. Bitte klick noch einmal auf „Verbinden“." },
  fehler: { ok: false, text: "Das Verbinden hat nicht geklappt. Bitte versuch es noch einmal und stimme allen Berechtigungen zu." },
  "nicht-verfuegbar": { ok: false, text: "Diese Verbindung schalten wir gerade frei. Bis dahin hilft dir das Kalender-Abo unten." },
  "keine-berechtigung": { ok: false, text: "Verbindungen richtet die Inhaberin oder ein Admin ein." },
  "zahlung-aktiv": { ok: true, text: "Dein Stripe-Konto ist bereit. Leg unten fest, für welche Leistungen du eine Anzahlung möchtest." },
  "zahlung-offen": { ok: false, text: "Stripe braucht noch Angaben von dir. Klick auf „Einrichtung fortsetzen“, sobald du sie zur Hand hast." },
};

export default async function EinstellungenPage({ searchParams }: PageProps<"/einstellungen">) {
  const ctx = await requireStaffPage();
  const { abo, verbindung, konto } = await searchParams;
  // Rückkehr von Stripe bzw. aus der Bestätigungs-E-Mail: gleich im passenden Tab (der Anker in der Adresse hat Vorrang)
  const initialTab = abo ? "tarif" : konto ? "konto" : "kanaele";
  const canEdit = ctx.role === "owner" || ctx.role === "admin";
  const { data: me } = await ctx.db.auth.getUser();
  const accountBlocked = publicDemoBlock(ctx.config)?.error ?? null;
  const kontoNotice = konto === "email-geaendert" ? "Deine neue E-Mail-Adresse ist bestätigt und gilt ab sofort für die Anmeldung." : null;
  const accountCard = (
    <Card id="konto" title="Dein Konto">
      {kontoNotice && (
        <p role="status" className="mb-3 rounded-lg border bg-status-ai-bg p-3 text-sm">
          {kontoNotice}
        </p>
      )}
      <AccountCard email={me.user?.email ?? ""} blocked={accountBlocked} />
    </Card>
  );
  if (!canEdit) {
    return (
      <div className="mx-auto max-w-3xl space-y-6">
        <PageHeader title="Einstellungen" />
        <p className="rounded-lg border bg-muted p-3 text-sm">Einstellungen für den Betrieb ändert die Inhaberin oder ein Admin. Dein eigenes Konto kannst du hier absichern.</p>
        <Card id="sicherheit" title="Sicherheit deines Kontos">
          <MfaCard enabled={((await ctx.db.auth.mfa.listFactors()).data?.totp?.length ?? 0) > 0} recommended={false} />
        </Card>
        {accountCard}
      </div>
    );
  }
  const svc = createServiceClient();
  const connectors = await getConnectorOverview(svc, ctx.config, ctx.businessId, ctx.branch.code, ctx.branch.booking_model);
  const [{ data: feeds }, { data: feedResources }] = await Promise.all([
    ctx.db.from("calendar_feeds").select("id, resource_id, created_at, last_used_at").eq("business_id", ctx.businessId).is("revoked_at", null).order("created_at"),
    ctx.db.from("resources").select("id, name").eq("business_id", ctx.businessId).eq("active", true).order("sort").order("name"),
  ]);
  const connectionNotice = CONNECTION_NOTICES[typeof verbindung === "string" ? verbindung : ""] ?? null;
  const { data: overages } = await ctx.db.from("overage_charges").select("period, amount_cents, status").eq("business_id", ctx.businessId).order("period", { ascending: false }).limit(3);
  const [billing, { data: link }, { data: team }, { data: business }, { data: sub }, { data: tokens }, { count: failed }, channels, { data: invitations }] = await Promise.all([
    getBusinessBilling(svc, ctx.businessId, new Date()),
    ctx.db
      .from("chatwoot_links")
      .select("account_id, handoff_team_id, handoff_label, whatsapp_inbox_id, status, last_event_at")
      .eq("business_id", ctx.businessId)
      .maybeSingle(),
    ctx.db.from("staff_memberships").select("user_id, display_name, role").eq("business_id", ctx.businessId).order("role").order("display_name"),
    ctx.db.from("businesses").select("name, assistant_name, address_form, crm_provider, retention_days_closed_conversations, assistant_provider, weekly_report_enabled, lead_contact_after_minutes, deposit_hold_minutes").eq("id", ctx.businessId).single(),
    svc.from("business_subscriptions").select("status, billing_accounts(stripe_customer_id)").eq("business_id", ctx.businessId).maybeSingle(),
    ctx.db.from("mcp_tokens").select("id, name, scopes, created_at, last_used_at, revoked_at").eq("business_id", ctx.businessId).order("created_at", { ascending: false }).limit(20),
    ctx.db.from("messages").select("id", { count: "exact", head: true }).eq("business_id", ctx.businessId).eq("delivery_status", "failed"),
    getChannelState(svc, ctx.config, ctx.businessId),
    ctx.db
      .from("staff_invitations")
      .select("id, email, role, created_at, expires_at")
      .eq("business_id", ctx.businessId)
      .is("accepted_at", null)
      .is("revoked_at", null)
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: false }),
  ]);
  const { data: depositServices } = await ctx.db.from("services").select("id, name, deposit_cents").eq("business_id", ctx.businessId).eq("active", true).order("sort").order("name");
  const { data: mfaFactors } = await ctx.db.auth.mfa.listFactors();
  const mfaEnabled = (mfaFactors?.totp?.length ?? 0) > 0;
  const deletion = ctx.role === "owner" ? await openDeletion(ctx.db, ctx.businessId) : null;
  const b = billing.budget;
  const c = ctx.config;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="Einstellungen" description="Kanäle, Öffnungszeiten, Team, Tarif, dein Konto und Daten." />
      <SettingsTabs
        initial={initialTab}
        tabs={[
          {
            id: "kanaele",
            label: "Kanäle",
            content: (
              <>
                <Card id="kanaele" title="Kanäle">
                  <p className="mb-3 text-sm text-muted-foreground">Verbinde die Kanäle, über die dir Kund·innen schreiben.</p>
                  <ChannelCards
                    {...channels}
                    isDemo={c.isDemo}
                    inboxUrl={c.chatwoot.publicUrl ?? null}
                    metaReady={{ whatsapp: Boolean(c.meta?.appId && c.meta.embeddedSignupConfigId), social: Boolean(c.meta?.appId) }}
                    canEdit={canEdit}
                  />
                  {(failed ?? 0) > 0 && (
                    <p className="mt-3 flex gap-2 text-sm text-status-team-required">
                      <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden /> {failed} Nachricht{failed === 1 ? "" : "en"} nicht zugestellt – wir versuchen es automatisch erneut.
                    </p>
                  )}
                </Card>

                <Card id="verbindungen" title="Verbindungen">
                  <p className="mb-3 text-sm text-muted-foreground">Was mit Tresen verbunden ist – und ob es läuft.</p>
                  {connectionNotice && (
                    <p role="status" className={`mb-3 rounded-lg border p-3 text-sm ${connectionNotice.ok ? "bg-status-ai-bg" : "bg-status-team-required-bg"}`}>
                      {connectionNotice.text}
                    </p>
                  )}
                  <ConnectionsList
                    items={connectors}
                    actions={(c) =>
                      c.manageable && c.state !== "unavailable" ? (
                        c.key === "meta" ? <MetaConnect state={c.state} /> : c.key === "anzahlung" ? <DepositConnect state={c.state} /> : <ConnectionActions provider={c.key} name={c.name} state={c.state} />
                      ) : null
                    }
                  />
                  {ctx.branch.booking_model !== "lead" && (
                    <CalendarFeeds
                      bookingPlural={ctx.branch.vocabulary.booking_plural}
                      resources={(feedResources ?? []).map((r) => ({ id: r.id, name: r.name }))}
                      feeds={(feeds ?? []).map((f) => ({
                        id: f.id,
                        resourceName: (feedResources ?? []).find((r) => r.id === f.resource_id)?.name ?? null,
                        createdAt: formatBerlin(new Date(f.created_at), "dd.MM.yyyy"),
                        lastUsedAt: f.last_used_at ? formatBerlin(new Date(f.last_used_at), "dd.MM. HH:mm") : null,
                      }))}
                    />
                  )}
                  {connectors.some((c) => c.key === "anzahlung" && c.state === "connected") && (
                    <DepositSettings
                      services={(depositServices ?? []).map((s) => ({ id: s.id, name: s.name, euros: s.deposit_cents ? (s.deposit_cents / 100).toLocaleString("de-DE", { minimumFractionDigits: s.deposit_cents % 100 ? 2 : 0 }) : "" }))}
                      holdMinutes={business?.deposit_hold_minutes ?? 120}
                      canEdit={canEdit}
                    />
                  )}
                  <LeadContactSetting initial={[60, 120, 1440].includes(business?.lead_contact_after_minutes ?? -1) ? business!.lead_contact_after_minutes : business?.lead_contact_after_minutes == null ? null : 120} canEdit={canEdit} />
                  <WeeklyReportToggle initial={business?.weekly_report_enabled ?? true} canEdit={canEdit} />
                </Card>

                <Card id="erweitert" title="Erweitert">
                  <div className="space-y-8">
                    <p className="text-sm text-muted-foreground">Technische Einstellungen. Normalerweise musst du hier nichts ändern.</p>

                    {business && (
                      <section className="space-y-2">
                        <h3 className="text-sm font-semibold">Betrieb & Buchungssoftware</h3>
                        <ProfileForm
                          initial={{
                            name: business.name,
                            assistant_name: business.assistant_name,
                            address_form: business.address_form === "sie" ? "sie" : "du",
                            crm_provider: business.crm_provider === "magicline" ? "magicline" : "internal",
                          }}
                          canEdit={canEdit}
                        />
                      </section>
                    )}

                    <section className="space-y-2">
                      <h3 className="text-sm font-semibold">Team-Inbox (technische Verbindung)</h3>
                      <p className="text-xs text-muted-foreground">Wird bei der Registrierung automatisch angelegt. Nur ändern, wenn der Support dich darum bittet.</p>
                      <ChatwootLinkForm
                        webhookBase={`${c.baseUrl}/api/channels/chatwoot/`}
                        initial={
                          link
                            ? {
                                accountId: String(link.account_id),
                                handoffTeamId: link.handoff_team_id ? String(link.handoff_team_id) : "",
                                handoffLabel: link.handoff_label,
                                whatsappInboxId: link.whatsapp_inbox_id ? String(link.whatsapp_inbox_id) : "",
                                status: link.status === "disabled" ? "disabled" : "active",
                              }
                            : null
                        }
                      />
                    </section>

                    <section className="space-y-2">
                      <h3 className="text-sm font-semibold">KI-Agenten (MCP-Zugänge)</h3>
                      <McpTokens
                        endpoint={`${c.baseUrl}/api/mcp`}
                        tokens={(tokens ?? []).map((t) => ({
                          id: t.id,
                          name: t.name,
                          scopes: t.scopes,
                          createdAt: t.created_at,
                          lastUsed: t.last_used_at ? formatBerlin(new Date(t.last_used_at), "dd.MM.yyyy, HH:mm") : null,
                          revoked: Boolean(t.revoked_at),
                        }))}
                      />
                    </section>

                    <section className="space-y-1 text-xs text-muted-foreground">
                      <h3 className="text-sm font-semibold text-foreground">Sprachmodell</h3>
                      <p>
                        {c.assistant.provider === "anthropic"
                          ? `Anthropic ${c.assistant.anthropicModel}`
                          : c.assistant.provider === "openai"
                            ? `OpenAI ${c.assistant.openaiModel}`
                            : "Demo-Modus ohne externes Sprachmodell"}{" "}
                        · max. {c.assistant.maxToolCalls} Werkzeugaufrufe je Nachricht · {c.assistant.timeoutMs / 1000} s Zeitlimit · Tageslimit {c.assistant.dailyModelCallLimit} Aufrufe
                      </p>
                      {(c.assistant.available?.length ?? 0) > 1 && (
                        <ModelProviderForm available={c.assistant.available!} current={business?.assistant_provider ?? null} defaultProvider={c.assistant.provider} />
                      )}
                    </section>
                  </div>
                </Card>
              </>
            ),
          },
          {
            id: "oeffnungszeiten",
            label: "Öffnungszeiten",
            content: (
              <>
                <Card id="oeffnungszeiten" title="Öffnungszeiten & Feiertage">
                  <OpeningHoursCard ctx={ctx} canEdit={canEdit} />
                </Card>
              </>
            ),
          },
          {
            id: "team",
            label: "Team",
            content: (
              <>
                <Card id="team" title="Team">
                  <TeamManager
                    members={(team ?? []).map((m) => ({ userId: m.user_id, name: m.display_name, role: m.role as StaffRole, roleLabel: ROLE_LABELS[m.role as StaffRole] ?? m.role }))}
                    invitations={(invitations ?? []).map((i) => ({ id: i.id, email: i.email, roleLabel: ROLE_LABELS[i.role as StaffRole] ?? i.role, expiresAt: i.expires_at }))}
                    currentUserId={ctx.userId}
                    isDemo={c.isDemo}
                  />
                </Card>
              </>
            ),
          },
          {
            id: "tarif",
            label: "Tarif",
            content: (
              <>
                <Card id="tarif" title="Tarif & Budget">
                  {abo === "erfolg" && (
                    <p role="status" className="mb-3 text-sm">
                      Danke! Deine Zahlung wird bestätigt – das kann einen Moment dauern.
                    </p>
                  )}
                  {abo === "abgebrochen" && (
                    <p role="status" className="mb-3 text-sm text-muted-foreground">
                      Der Bezahlvorgang wurde abgebrochen. Du kannst es jederzeit erneut versuchen.
                    </p>
                  )}
                  <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
                    <dt className="text-muted-foreground">Tarif</dt>
                    <dd>{billing.plan ? `${billing.plan.name} · ${eur(billing.plan.monthly_price_cents / 100)} im Monat` : "Kein Abo"}</dd>
                    <dt className="text-muted-foreground">Inklusive</dt>
                    <dd>{eur(b.budgetEur)} für WhatsApp und Assistentin</dd>
                    <dt className="text-muted-foreground">Verbraucht</dt>
                    <dd>
                      {eur(b.spentEur)} seit {formatBerlin(new Date(`${billing.periodStart}T12:00:00Z`), "d. MMMM")} ({b.percent.toLocaleString("de-DE")} %)
                    </dd>
                  </dl>
                  <div
                    className="mt-3 h-2 overflow-hidden rounded bg-muted"
                    role="progressbar"
                    aria-label="Budgetverbrauch"
                    aria-valuenow={Math.min(100, b.percent)}
                    aria-valuemin={0}
                    aria-valuemax={100}
                  >
                    <div className={b.percent >= 100 ? "h-full bg-destructive" : b.percent >= 80 ? "h-full bg-status-team-required" : "h-full bg-primary"} style={{ width: `${Math.min(100, b.percent)}%` }} />
                  </div>
                  {b.thresholds.length > 0 && (
                    <p role="alert" className="mt-3 text-sm text-status-team-required">
                      {b.percent >= 100
                        ? b.marketingAllowed
                          ? `Budget überschritten – ${eur(b.overageEur)} werden zusätzlich abgerechnet.`
                          : "Budget aufgebraucht – Werbe-Nachrichten pausieren. Antworten an Kund·innen laufen weiter."
                        : "80 % des Budgets erreicht."}
                    </p>
                  )}
                  <div className="mt-4 max-w-md">
                    <OveragePolicyForm initial={billing.policy} disabled={!billing.plan} />
                  </div>
                  {(overages ?? []).length > 0 && (
                    <div className="mt-4">
                      <h3 className="text-sm font-semibold">Mehrverbrauch</h3>
                      <ul className="mt-1 space-y-1 text-sm" aria-label="Mehrverbrauch je Monat">
                        {(overages ?? []).map((o) => (
                          <li key={o.period} className="flex flex-wrap justify-between gap-x-4 text-muted-foreground">
                            <span>
                              {formatBerlin(new Date(`${o.period}-15T12:00:00Z`), "MMMM yyyy")}: <span className="font-medium text-foreground tabular-nums">{(o.amount_cents / 100).toLocaleString("de-DE", { style: "currency", currency: "EUR" })}</span>{" "}
                              über dem inklusiven Budget
                            </span>
                            <span>{o.status === "invoiced" ? "kommt auf deine nächste Rechnung" : "wird noch berechnet"}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {ctx.role === "owner" && (
                    <div className="mt-4">
                      <BillingStep status={sub?.status ?? null} hasStripe={Boolean(c.stripe?.secretKey)} hasCustomer={Boolean(sub?.billing_accounts?.stripe_customer_id)} />
                    </div>
                  )}
                </Card>
              </>
            ),
          },
          {
            id: "konto",
            label: "Konto",
            content: (
              <>
                {accountCard}
                <Card id="sicherheit" title="Sicherheit deines Kontos">
                  <MfaCard enabled={mfaEnabled} recommended={ctx.role === "owner"} />
                </Card>
              </>
            ),
          },
          {
            id: "daten",
            label: "Daten",
            content: (
              <>
                <Card id="aufbewahrung" title="Datenaufbewahrung">
                  <p className="mb-3 text-sm text-muted-foreground">Wie lange abgeschlossene Gespräche gespeichert bleiben. Ohne Angabe wird nichts automatisch gelöscht.</p>
                  <RetentionForm days={business?.retention_days_closed_conversations ?? null} canEdit={canEdit} />
                </Card>
                {ctx.role === "owner" && (
                  <Card id="daten" title="Daten & Konto">
                    <DataCard
                      businessName={ctx.businessName}
                      pendingUntil={deletion ? formatBerlin(new Date(deletion.purgeAfter), "d. MMMM yyyy") : null}
                      blocked={accountBlocked}
                    />
                  </Card>
                )}
              </>
            ),
          },
        ]}
      />
    </div>
  );
}
