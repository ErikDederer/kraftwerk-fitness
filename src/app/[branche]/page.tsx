import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Check, X } from "lucide-react";
import { ChatDemo } from "@/components/marketing/chat-demo";
import { SavingsCalculator } from "@/components/marketing/savings-calculator";
import { FaqJsonLd, FaqSection, FinalCta, Pricing, Steps } from "@/components/marketing/sections";
import { SiteFooter, SiteHeader } from "@/components/marketing/site-chrome";
import { Button } from "@/components/ui/button";
import { faqFor, isLandingSlug } from "@/domain/landing";
import { getConfigResult } from "@/server/config";
import { getLanding, listLandingTiles, listPublicPlans } from "@/server/landing";
import { createUserClient } from "@/server/supabase/clients";

export const dynamic = "force-dynamic";

async function load(slug: string) {
  if (!isLandingSlug(slug) || !getConfigResult().ok) return null;
  const db = await createUserClient();
  const data = await getLanding(db, slug);
  return data ? { db, data } : null;
}

export async function generateMetadata({ params }: { params: Promise<{ branche: string }> }): Promise<Metadata> {
  const { branche } = await params;
  const loaded = await load(branche);
  if (!loaded) return { title: "Seite nicht gefunden", robots: { index: false, follow: false } };
  const l = loaded.data.pkg.landing;
  const title = `${l.title} – Tresen AI`;
  return {
    title: { absolute: title },
    description: l.meta_description,
    alternates: { canonical: `/${branche}` },
    openGraph: { title, description: l.meta_description, type: "website", locale: "de_DE", siteName: "Tresen AI", url: `/${branche}` },
    twitter: { card: "summary_large_image", title, description: l.meta_description },
    robots: { index: true, follow: true },
  };
}

/** Öffentliche Unterseite je Branche: Schmerzpunkte, Lösung, Beispiel-Chat, Rechenbeispiel, Preise, FAQ. */
export default async function BranchLandingPage({ params }: { params: Promise<{ branche: string }> }) {
  const { branche } = await params;
  const loaded = await load(branche);
  if (!loaded) notFound();
  const { db, data } = loaded;
  const { pkg, siblings } = data;
  const l = pkg.landing;
  const v = pkg.vocabulary;
  const [plans, tiles] = await Promise.all([listPublicPlans(db), listLandingTiles(db)]);
  const registerHref = `/registrieren?branche=${pkg.code}`;
  const faqs = faqFor(v);

  return (
    <div className="min-h-screen bg-background">
      <SiteHeader registerHref={registerHref} />
      <main id="inhalt">
        <section className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-12 sm:py-20 lg:grid-cols-[minmax(0,1fr)_24rem]">
          <div>
            <p className="text-sm font-medium text-primary">{l.title}</p>
            <h1 className="mt-2 max-w-2xl text-4xl font-bold tracking-tight text-balance sm:text-5xl">{l.headline}</h1>
            <p className="mt-5 max-w-xl text-lg text-muted-foreground">{l.subline}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Button size="lg" asChild>
                <Link href={registerHref}>14 Tage kostenlos testen</Link>
              </Button>
              <Button size="lg" variant="outline" asChild>
                <Link href="#preise">Preise ansehen</Link>
              </Button>
            </div>
            {siblings.length > 0 && (
              <p className="mt-5 text-sm text-muted-foreground">
                Auch für:{" "}
                {siblings.map((s, i) => (
                  <span key={s.code}>
                    {i > 0 && ", "}
                    <Link href={`/registrieren?branche=${s.code}`} className="font-medium text-foreground hover:underline">
                      {s.name}
                    </Link>
                  </span>
                ))}
              </p>
            )}
          </div>
          {l.chat.length > 0 && <ChatDemo messages={l.chat} />}
        </section>

        <section aria-labelledby="alltag" className="border-y bg-muted/30">
          <div className="mx-auto grid max-w-6xl gap-10 px-4 py-16 lg:grid-cols-2">
            <div>
              <h2 id="alltag" className="text-2xl font-semibold">
                Kommt dir das bekannt vor?
              </h2>
              <ul className="mt-6 space-y-4">
                {l.pains.map((p) => (
                  <li key={p.title} className="flex gap-3">
                    <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-status-team-required-bg text-status-team-required">
                      <X className="size-3.5" aria-hidden />
                    </span>
                    <span>
                      <span className="block font-medium">{p.title}</span>
                      <span className="block text-sm text-muted-foreground">{p.text}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h2 className="text-2xl font-semibold">So hilft dir Tresen AI</h2>
              <ul className="mt-6 space-y-4">
                {l.solutions.map((s) => (
                  <li key={s.title} className="flex gap-3">
                    <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-status-ai-bg text-status-ai">
                      <Check className="size-3.5" aria-hidden />
                    </span>
                    <span>
                      <span className="block font-medium">{s.title}</span>
                      <span className="block text-sm text-muted-foreground">{s.text}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        <section aria-labelledby="rechnung" className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-16 lg:grid-cols-2">
          <div>
            <h2 id="rechnung" className="text-2xl font-semibold">
              Was bringt dir das im Monat?
            </h2>
            <p className="mt-3 text-muted-foreground">
              Jede Nachricht, die deine Assistentin beantwortet, musst du nicht zwischen Tür und Angel tippen. Zieh den Regler auf die Zahl der
              Nachrichten, die deine {v.customer_plural} dir im Monat schreiben.
            </p>
            <p className="mt-3 text-sm text-muted-foreground">
              Schreiben dich {v.customer_plural} zuerst an, sind die Antworten auf WhatsApp in der Regel kostenlos. In der App siehst du die Ersparnis
              laufend – mit deinen eigenen Annahmen.
            </p>
          </div>
          <SavingsCalculator />
        </section>

        <div className="border-t bg-muted/30">
          <Steps />
        </div>
        <Pricing plans={plans} registerHref={registerHref} />
        <FaqSection faqs={faqs} />
        <FinalCta title={`Starte heute mit ${v.business_your_dat}`} registerHref={registerHref} />
        <FaqJsonLd faqs={faqs} />
      </main>
      <SiteFooter branches={tiles.filter((t) => t.slug !== branche).map((t) => ({ slug: t.slug, name: t.name }))} />
    </div>
  );
}
