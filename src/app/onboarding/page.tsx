import type { Metadata } from "next";
import { toBranchTile } from "@/components/branch/branch-picker";
import { listBranchPackages } from "@/server/branches";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Check } from "lucide-react";
import { InlineTestChat } from "@/components/assistant/inline-test-chat";
import { Brand } from "@/components/app-shell/brand";
import { DemoBanner } from "@/components/app-shell/demo-banner";
import { ChannelCards } from "@/components/channels/channel-cards";
import { ConfigError } from "@/components/config-error";
import { KnowledgeEditor } from "@/components/knowledge/knowledge-editor";
import { BusinessStep } from "@/components/onboarding/steps";
import { Button } from "@/components/ui/button";
import { questionnaireFor, sortByQuestionnaire } from "@/domain/branches";
import { cn } from "@/lib/utils";
import { completeOnboarding } from "@/server/actions/onboarding";
import { getSessionUser, getStaffContext } from "@/server/auth/context";
import { getChannelState } from "@/server/chatwoot/channels";
import { getConfigResult } from "@/server/config";
import { getConversationDetail } from "@/server/queries/inbox";
import { createServiceClient } from "@/server/supabase/clients";

export const metadata: Metadata = { title: "Einrichtung" };
export const dynamic = "force-dynamic";

/** Höchstens vier Schritte. Das Abo schließt du später unter Einstellungen ab (Checkliste auf „Start“). */
const STEPS = [
  { id: "business", label: "Dein Betrieb" },
  { id: "kanaele", label: "Kanäle verbinden" },
  { id: "wissen", label: "Über deinen Betrieb" },
  { id: "testchat", label: "Ausprobieren" },
] as const;
type StepId = (typeof STEPS)[number]["id"];

/** Die drei Fragen, ohne die die Assistentin kaum helfen kann. */
const ESSENTIAL = ["opening_hours", "pricing", "address"];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const eur = (cents: number) => (cents / 100).toLocaleString("de-DE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });

export default async function OnboardingPage({ searchParams }: PageProps<"/onboarding">) {
  const cfg = getConfigResult();
  if (!cfg.ok) return <ConfigError problems={cfg.problems} />;
  const config = cfg.config;
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const staff = await getStaffContext();
  const QUESTIONS = staff ? questionnaireFor(staff.branch) : [];
  const stepLabel = (s: { id: StepId; label: string }) => (s.id === "wissen" && staff ? `Über ${staff.branch.vocabulary.business_your_acc}` : s.label);
  const sp = await searchParams;
  const testId = typeof sp.test === "string" && UUID_RE.test(sp.test) ? sp.test : null;

  const branche = typeof sp.branche === "string" ? sp.branche : null;
  const initialBranch = branche ?? user.branchHint;
  const tiles = (await listBranchPackages(user.db)).map(toBranchTile);
  const { data: plans } = await user.db.from("plans").select("code, name, description, monthly_price_cents, included_budget_cents").order("sort");

  const done: Record<StepId, boolean> = { business: Boolean(staff), kanaele: false, wissen: false, testchat: false };
  let channels: Awaited<ReturnType<typeof getChannelState>> | null = null;
  let knowledge: { key: string; title: string; content: string; updated_at: string }[] = [];
  let test: Awaited<ReturnType<typeof getConversationDetail>> = null;
  if (staff) {
    const svc = createServiceClient();
    const [c, k, msgs, t] = await Promise.all([
      getChannelState(svc, config, staff.businessId),
      staff.db.from("knowledge_items").select("key, title, content, updated_at").eq("business_id", staff.businessId).order("sort"),
      staff.db.from("messages").select("id", { count: "exact", head: true }).eq("business_id", staff.businessId).eq("role", "assistant"),
      testId ? getConversationDetail(staff, testId) : Promise.resolve(null),
    ]);
    channels = c;
    knowledge = sortByQuestionnaire(k.data ?? [], QUESTIONS);
    test = t;
    done.kanaele = c.connected.length > 0;
    done.wissen = ESSENTIAL.every((key) => knowledge.find((x) => x.key === key)?.content.trim());
    done.testchat = (msgs.count ?? 0) > 0;
  }
  const requested = STEPS.find((s) => s.id === sp.schritt)?.id;
  const step: StepId = !staff ? "business" : (requested ?? STEPS.find((s) => !done[s.id])?.id ?? "testchat");
  const index = STEPS.findIndex((s) => s.id === step);
  const next = STEPS[index + 1]?.id;
  const canEdit = staff ? staff.role !== "staff" : true;

  return (
    <div className="flex min-h-screen flex-col">
      {config.isDemo && <DemoBanner />}
      <header className="flex items-center justify-between gap-3 border-b bg-card px-4 py-3 sm:px-8">
        <Brand />
        {staff && (
          <Link href="/start" className="text-sm text-muted-foreground hover:text-foreground hover:underline">
            Später weitermachen
          </Link>
        )}
      </header>
      <main id="inhalt" className="mx-auto w-full max-w-3xl flex-1 space-y-6 px-4 py-8">
        <div>
          <h1 className="text-2xl font-semibold">Einrichtung{staff ? ` – ${staff.businessName}` : ""}</h1>
          <p className="text-sm text-muted-foreground">Vier kurze Schritte. Du kannst jederzeit unterbrechen.</p>
        </div>

        <nav aria-label="Schritte der Einrichtung" className="space-y-2">
          <p className="text-sm font-medium">
            Schritt {index + 1} von {STEPS.length}
          </p>
          <div className="h-1.5 overflow-hidden rounded bg-muted" role="progressbar" aria-label="Fortschritt" aria-valuemin={1} aria-valuemax={STEPS.length} aria-valuenow={index + 1}>
            <div className="h-full bg-primary transition-all" style={{ width: `${((index + 1) / STEPS.length) * 100}%` }} />
          </div>
          <ol className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {STEPS.map((s, i) => {
              const content = (
                <>
                  <span className={cn("grid size-5 place-items-center rounded-full border text-[11px]", done[s.id] && "border-primary bg-primary text-primary-foreground")}>
                    {done[s.id] ? <Check className="size-3" aria-label="erledigt" /> : i + 1}
                  </span>
                  {stepLabel(s)}
                </>
              );
              return (
                <li key={s.id}>
                  {staff ? (
                    <Link
                      href={`/onboarding?schritt=${s.id}`}
                      aria-current={step === s.id ? "step" : undefined}
                      className={cn("inline-flex items-center gap-1.5", step === s.id ? "font-medium" : "text-muted-foreground hover:text-foreground")}
                    >
                      {content}
                    </Link>
                  ) : (
                    <span aria-current={step === s.id ? "step" : undefined} className={cn("inline-flex items-center gap-1.5", step === s.id ? "font-medium" : "text-muted-foreground")}>
                      {content}
                    </span>
                  )}
                </li>
              );
            })}
          </ol>
        </nav>

        <section className="space-y-4 rounded-xl border bg-card p-5" aria-labelledby="schritt-titel">
          <h2 id="schritt-titel" className="text-lg font-semibold">
            {stepLabel(STEPS[index])}
          </h2>

          {step === "business" &&
            (staff ? (
              <p className="text-sm">
                „{staff.businessName}“ ist angelegt. Weiter mit den Kanälen – oder lege einen weiteren Betrieb deiner Kette an (−20 %):
              </p>
            ) : (
              <p className="text-sm text-muted-foreground">Was für ein Betrieb bist du, wie heißt er, und welcher Tarif passt? Du kannst 14 Tage kostenlos testen.</p>
            ))}
          {step === "business" && (
            <BusinessStep
              tiles={tiles}
              initialBranch={initialBranch}
              plans={(plans ?? []).map((p) => ({
                code: p.code,
                name: p.name,
                description: p.description,
                price: eur(p.monthly_price_cents),
                budget: eur(p.included_budget_cents),
              }))}
            />
          )}

          {step === "kanaele" && staff && channels && (
            <>
              <p className="text-sm text-muted-foreground">Über welche Kanäle schreiben dir Kund·innen? Ein Kanal reicht für den Anfang.</p>
              <ChannelCards
                {...channels}
                isDemo={config.isDemo}
                inboxUrl={config.chatwoot.publicUrl ?? null}
                metaReady={{ whatsapp: Boolean(config.meta?.appId && config.meta.embeddedSignupConfigId), social: Boolean(config.meta?.appId) }}
                canEdit={canEdit}
              />
            </>
          )}

          {step === "wissen" && staff && (
            <>
              <p className="text-sm text-muted-foreground">Deine Assistentin antwortet nur mit diesen Angaben. Fang mit den ersten drei an – den Rest kannst du später ergänzen.</p>
              {knowledge.map((k) => {
                const q = QUESTIONS.find((x) => x.key === k.key);
                return (
                  <KnowledgeEditor
                    key={k.key}
                    itemKey={k.key}
                    title={k.title}
                    question={q?.question}
                    example={q?.example}
                    initial={k.content}
                    updatedAt={k.updated_at}
                    canEdit={canEdit}
                  />
                );
              })}
            </>
          )}

          {step === "testchat" && staff && (
            <>
              <p className="text-sm text-muted-foreground">Schreib deiner Assistentin wie eine Kundin. Es wird nichts verschickt.</p>
              <InlineTestChat
                conversationId={test ? test.conversation.id : null}
                messages={test?.messages ?? []}
                allowedOrigin={new URL(config.baseUrl).origin}
                assistantName={staff.assistantName}
                basePath="/onboarding?schritt=testchat"
              />
            </>
          )}

          {staff && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-4">
              <Link href="/start" className="text-sm text-muted-foreground hover:text-foreground hover:underline">
                Später weitermachen
              </Link>
              {next ? (
                <Button asChild>
                  <Link href={`/onboarding?schritt=${next}`}>Weiter</Link>
                </Button>
              ) : (
                <form action={completeOnboarding}>
                  <Button type="submit">Fertig – zu Start</Button>
                </form>
              )}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
