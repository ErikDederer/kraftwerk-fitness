import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CheckCircle2, Circle } from "lucide-react";
import { Brand } from "@/components/app-shell/brand";
import { DemoBanner } from "@/components/app-shell/demo-banner";
import { ConfigError } from "@/components/config-error";
import { KnowledgeEditor } from "@/components/knowledge/knowledge-editor";
import { BillingStep, InboxStep, StudioStep } from "@/components/onboarding/steps";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { completeOnboarding } from "@/server/actions/onboarding";
import { getSessionUser, getStaffContext } from "@/server/auth/context";
import { getConfigResult } from "@/server/config";
import { createServiceClient } from "@/server/supabase/clients";

export const metadata: Metadata = { title: "Einrichtung" };
export const dynamic = "force-dynamic";

const STEPS = [
  { id: "studio", label: "Studio & Tarif" },
  { id: "kanaele", label: "Kanäle verbinden" },
  { id: "wissen", label: "Wissen ausfüllen" },
  { id: "testchat", label: "Testchat" },
  { id: "abo", label: "Abo" },
] as const;
type StepId = (typeof STEPS)[number]["id"];

const eur = (cents: number) => (cents / 100).toLocaleString("de-DE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });

export default async function OnboardingPage({ searchParams }: PageProps<"/onboarding">) {
  const cfg = getConfigResult();
  if (!cfg.ok) return <ConfigError problems={cfg.problems} />;
  const config = cfg.config;
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const staff = await getStaffContext();
  const { schritt, status } = await searchParams;

  const { data: plans } = await user.db.from("plans").select("code, name, description, monthly_price_cents, included_budget_cents").order("sort");

  // Fortschritt je Schritt
  const done: Record<StepId, boolean> = { studio: Boolean(staff), kanaele: false, wissen: false, testchat: false, abo: false };
  let link: { account_id: number } | null = null;
  let knowledge: { key: string; title: string; content: string; updated_at: string }[] = [];
  let sub: { status: string; billing_accounts: { stripe_customer_id: string | null } | null } | null = null;
  if (staff) {
    const svc = createServiceClient();
    const [l, k, msgs, s] = await Promise.all([
      svc.from("chatwoot_links").select("account_id").eq("studio_id", staff.studioId).maybeSingle(),
      staff.db.from("knowledge_items").select("key, title, content, updated_at").eq("studio_id", staff.studioId).order("sort"),
      staff.db.from("messages").select("id", { count: "exact", head: true }).eq("studio_id", staff.studioId).eq("role", "assistant"),
      svc.from("studio_subscriptions").select("status, billing_accounts(stripe_customer_id)").eq("studio_id", staff.studioId).maybeSingle(),
    ]);
    link = l.data;
    knowledge = k.data ?? [];
    sub = s.data;
    done.kanaele = Boolean(link);
    done.wissen = knowledge.filter((x) => x.content.trim()).length >= 3;
    done.testchat = (msgs.count ?? 0) > 0;
    done.abo = sub?.status === "active";
  }
  const requested = STEPS.find((s) => s.id === schritt)?.id;
  const step: StepId = !staff ? "studio" : (requested ?? STEPS.find((s) => !done[s.id])?.id ?? "abo");
  const isOwner = staff?.role === "owner";
  const nextOf = (id: StepId) => STEPS[STEPS.findIndex((s) => s.id === id) + 1]?.id;

  return (
    <div className="flex min-h-screen flex-col">
      {config.isDemo && <DemoBanner />}
      <header className="flex items-center justify-between border-b bg-card px-4 py-3 sm:px-8">
        <Brand />
        {staff && (
          <Link href="/uebersicht" className="text-sm underline">
            Zur Übersicht
          </Link>
        )}
      </header>
      <main id="inhalt" className="mx-auto w-full max-w-4xl flex-1 space-y-6 px-4 py-8">
        <div>
          <h1 className="text-2xl font-semibold">Einrichtung{staff ? ` – ${staff.studioName}` : ""}</h1>
          <p className="text-sm text-muted-foreground">Fünf Schritte bis zur ersten Antwort Ihrer digitalen Assistenz.</p>
        </div>

        <nav aria-label="Schritte der Einrichtung">
          <ol className="flex flex-wrap gap-2">
            {STEPS.map((s, i) => (
              <li key={s.id}>
                {staff ? (
                  <Link
                    href={`/onboarding?schritt=${s.id}`}
                    aria-current={step === s.id ? "step" : undefined}
                    className={cn("inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm", step === s.id && "border-primary bg-primary/5 font-medium")}
                  >
                    {done[s.id] ? <CheckCircle2 className="size-4 text-primary" aria-label="erledigt" /> : <Circle className="size-4 text-muted-foreground" aria-hidden />}
                    {i + 1}. {s.label}
                  </Link>
                ) : (
                  <span className={cn("inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm", step === s.id && "border-primary bg-primary/5 font-medium")}>
                    {i + 1}. {s.label}
                  </span>
                )}
              </li>
            ))}
          </ol>
        </nav>

        <section className="rounded-xl border bg-card p-5" aria-labelledby="schritt-titel">
          <h2 id="schritt-titel" className="mb-4 text-lg font-semibold">
            {STEPS.find((s) => s.id === step)!.label}
          </h2>

          {step === "studio" &&
            (staff ? (
              <p className="text-sm">
                Studio „{staff.studioName}“ ist angelegt. Weitere Studios Ihrer Kette erhalten 20 % Rabatt –{" "}
                <span className="text-muted-foreground">neues Studio anlegen:</span>
              </p>
            ) : null)}
          {step === "studio" && (
            <StudioStep
              plans={(plans ?? []).map((p) => ({
                code: p.code,
                name: p.name,
                description: p.description,
                price: eur(p.monthly_price_cents),
                budget: eur(p.included_budget_cents),
              }))}
            />
          )}

          {step === "kanaele" && staff && (
            <div className="space-y-4 text-sm">
              <p>
                Alle Kanäle laufen über Ihre Team-Inbox. Dort sehen Sie jedes Gespräch, übernehmen bei Bedarf und geben an die Assistenz zurück.
              </p>
              {isOwner ? (
                <InboxStep connected={done.kanaele} inboxBase={config.chatwoot.publicUrl ?? null} accountId={link?.account_id ?? null} />
              ) : (
                <p className="text-muted-foreground">Nur die Inhaber·in kann Kanäle verbinden.</p>
              )}
              <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
                <li>
                  <strong>WhatsApp:</strong>{" "}
                  {config.meta?.appId && config.meta.embeddedSignupConfigId
                    ? "In der Team-Inbox „Kanal hinzufügen → WhatsApp“ wählen und mit Ihrem Meta-Konto verbinden (Embedded Signup)."
                    : "Die Verbindung per Meta-Anmeldung (Embedded Signup) wird gerade freigeschaltet – wir melden uns."}
                </li>
                <li>
                  <strong>Instagram, Messenger, Website-Chat:</strong> ebenfalls unter „Kanal hinzufügen“.
                </li>
                <li>
                  Danach in den Kanal-Einstellungen unter „Bot“ die <strong>Tresen Assistenz</strong> auswählen.
                </li>
              </ul>
              <NextLink to={nextOf("kanaele")} />
            </div>
          )}

          {step === "wissen" && staff && (
            <div className="space-y-4">
              <p className="text-sm text-muted-foreground">
                Die Assistenz antwortet ausschließlich mit diesen Angaben. Mindestens Öffnungszeiten, Adresse und Tarife ausfüllen.
              </p>
              {knowledge.map((k) => (
                <KnowledgeEditor key={k.key} itemKey={k.key} title={k.title} initial={k.content} updatedAt={k.updated_at} canEdit={staff.role !== "staff"} />
              ))}
              <NextLink to={nextOf("wissen")} />
            </div>
          )}

          {step === "testchat" && staff && (
            <div className="space-y-3 text-sm">
              <p>
                Schreiben Sie Ihrer Assistenz wie eine Kundin – mit einem fiktiven Testkontakt. Es verlässt dabei keine Nachricht das System.
              </p>
              <Button asChild>
                <Link href="/nachrichten">Zum Testchat (Nachrichten → „Testkontakt“ → „Simulator öffnen“)</Link>
              </Button>
              <p className="text-muted-foreground">{done.testchat ? "✓ Die Assistenz hat bereits geantwortet." : "Noch keine Antwort der Assistenz."}</p>
              <NextLink to={nextOf("testchat")} />
            </div>
          )}

          {step === "abo" && staff && (
            <div className="space-y-3 text-sm">
              {status === "erfolg" && <p role="status">Danke! Die Zahlung wird bestätigt – das kann einen Moment dauern.</p>}
              {status === "abgebrochen" && <p role="status">Der Bezahlvorgang wurde abgebrochen.</p>}
              <p>Status: {sub?.status === "active" ? "aktiv" : sub?.status === "trialing" ? "Testzeitraum" : (sub?.status ?? "–")}</p>
              {isOwner ? (
                <BillingStep status={sub?.status ?? null} hasStripe={Boolean(config.stripe?.secretKey)} hasCustomer={Boolean(sub?.billing_accounts?.stripe_customer_id)} />
              ) : (
                <p className="text-muted-foreground">Das Abo verwaltet die Inhaber·in.</p>
              )}
              <form action={completeOnboarding}>
                <Button type="submit" variant="outline">
                  Einrichtung abschließen
                </Button>
              </form>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}

function NextLink({ to }: { to?: string }) {
  if (!to) return null;
  return (
    <Button variant="outline" asChild>
      <Link href={`/onboarding?schritt=${to}`}>Weiter</Link>
    </Button>
  );
}
