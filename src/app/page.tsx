import { DemoEnterButton, publicDemoEnabled } from "@/components/marketing/demo-enter";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, Bot, CalendarCheck, Clock, Hand, Megaphone, MessagesSquare, ShieldCheck } from "lucide-react";
import { BranchIcon } from "@/components/branch/branch-icon";
import { ChatDemo } from "@/components/marketing/chat-demo";
import { FaqJsonLd, FaqSection, FinalCta, Pricing, Steps } from "@/components/marketing/sections";
import { SiteFooter, SiteHeader } from "@/components/marketing/site-chrome";
import { Button } from "@/components/ui/button";
import { faqFor } from "@/domain/landing";
import { getSessionUser } from "@/server/auth/context";
import { getConfigResult } from "@/server/config";
import { listLandingTiles, listPublicPlans } from "@/server/landing";
import { createUserClient } from "@/server/supabase/clients";

const DESCRIPTION =
  "Tresen AI beantwortet Anfragen auf WhatsApp, Instagram und deiner Website, bucht Termine, Tische und Zimmer und übergibt an dein Team – für Salons, Restaurants, Hotels, Werkstätten, Handwerk und mehr.";

export const metadata: Metadata = {
  title: { absolute: "Tresen AI – Die KI-Rezeption für deinen Betrieb" },
  description: DESCRIPTION,
  alternates: { canonical: "/" },
  openGraph: { title: "Tresen AI – Die KI-Rezeption für deinen Betrieb", description: DESCRIPTION, type: "website", locale: "de_DE", siteName: "Tresen AI" },
  robots: { index: true, follow: true },
};
export const dynamic = "force-dynamic";

const FEATURES = [
  { icon: MessagesSquare, title: "Alle Kanäle, eine Inbox", text: "WhatsApp, Instagram, Messenger und Website-Chat landen an einem Ort – dein Team antwortet auch vom Handy." },
  { icon: Bot, title: "Antwortet sofort – und ehrlich", text: "Die Assistentin stellt sich als KI vor. Sie antwortet nur mit dem, was du hinterlegt hast, und übergibt, wenn sie unsicher ist." },
  { icon: CalendarCheck, title: "Bucht, reserviert, nimmt auf", text: "Termine bei Fachkräften, Tische nach Personenzahl, Zimmer für mehrere Nächte – oder eine Anfrage für dein Team." },
  { icon: Hand, title: "Dein Team behält die Kontrolle", text: "Bei Beschwerden, Zahlungen oder Sonderwünschen übergibt sie – und schweigt, sobald jemand übernimmt." },
  { icon: Megaphone, title: "Kund·innen zurückholen – mit Augenmaß", text: "Nur mit Einwilligung, nie nach Abmeldung, höchstens eine Nachricht pro Person und Quartal." },
  { icon: ShieldCheck, title: "Datenschutz eingebaut", text: "Daten in der EU (Frankfurt) gespeichert, Abmeldung mit einem Wort, Export und Löschung je Kontakt, feste Budgetgrenzen." },
];

const HERO_CHAT = [
  { from: "customer" as const, text: "Hi! Habt ihr am Freitag noch etwas frei?" },
  { from: "assistant" as const, text: "Hallo, ich bin Tresa, die digitale Assistenz (KI). Am Freitag ist um 16:00 und um 17:30 Uhr etwas frei. Was passt dir besser?" },
  { from: "customer" as const, text: "17:30 bitte" },
  { from: "assistant" as const, text: "Erledigt – Freitag, 17:30 Uhr ist für dich gebucht. Bis dann!" },
];

export default async function LandingPage() {
  const cfg = getConfigResult();
  const user = cfg.ok ? await getSessionUser() : null;
  if (user) redirect("/start");
  const db = cfg.ok ? await createUserClient() : null;
  const [plans, tiles] = db ? await Promise.all([listPublicPlans(db), listLandingTiles(db)]) : [[], []];
  const faqs = faqFor({ customer_plural: "Kund·innen", booking_plural: "Buchungen" });

  return (
    <div className="min-h-screen bg-background">
      <SiteHeader />
      <main id="inhalt">
        <section className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-12 sm:py-20 lg:grid-cols-[minmax(0,1fr)_24rem]">
          <div>
            <h1 className="max-w-2xl text-4xl font-bold tracking-tight text-balance sm:text-5xl">Die KI-Rezeption für deinen Betrieb</h1>
            <p className="mt-5 max-w-xl text-lg text-muted-foreground">
              Tresen AI beantwortet Anfragen in Sekunden, bucht Termine, Tische und Zimmer und holt Kund·innen zurück – auf WhatsApp, Instagram und
              deiner Website. Dein Team übernimmt, wann immer es zählt.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              {publicDemoEnabled() ? (
                <DemoEnterButton />
              ) : (
                <Button size="lg" asChild>
                  <Link href="/registrieren">14 Tage kostenlos testen</Link>
                </Button>
              )}
              <Button size="lg" variant="outline" asChild>
                <Link href="#branchen">Deine Branche ansehen</Link>
              </Button>
            </div>
            <p className="mt-4 flex items-center gap-2 text-sm text-muted-foreground">
              <Clock className="size-4" aria-hidden /> Ohne Technikwissen in 15 Minuten startklar
            </p>
          </div>
          <ChatDemo messages={HERO_CHAT} />
        </section>

        {tiles.length > 0 && (
          <section id="branchen" aria-labelledby="branchen-titel" className="scroll-mt-6 border-y bg-muted/30">
            <div className="mx-auto max-w-6xl px-4 py-16">
              <h2 id="branchen-titel" className="text-center text-2xl font-semibold">
                Gemacht für deine Branche
              </h2>
              <p className="mx-auto mt-2 max-w-2xl text-center text-sm text-muted-foreground">
                Begriffe, Fragen und Vorlagen passen sich an – ein Hotel spricht von Zimmern und Gästen, ein Handwerksbetrieb von Anfragen.
              </p>
              <ul className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {tiles.map((t) => (
                  <li key={t.slug}>
                    <Link href={`/${t.slug}`} className="group flex h-full items-start gap-3 rounded-xl border bg-card p-4 transition hover:border-primary/50 hover:shadow-sm">
                      <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent text-accent-foreground">
                        <BranchIcon name={t.icon} className="size-5" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1 font-semibold">
                          {t.name}
                          <ArrowRight className="size-4 opacity-0 transition group-hover:translate-x-0.5 group-hover:opacity-100" aria-hidden />
                        </span>
                        <span className="mt-0.5 block text-sm text-muted-foreground">{t.headline}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
              <p className="mt-6 text-center text-sm text-muted-foreground">
                Deine Branche fehlt?{" "}
                <Link href="/registrieren" className="font-medium text-primary hover:underline">
                  Bei der Registrierung stehen viele weitere Branchen zur Wahl.
                </Link>
              </p>
            </div>
          </section>
        )}

        <section aria-labelledby="funktionen" className="mx-auto max-w-6xl px-4 py-16">
          <h2 id="funktionen" className="text-center text-2xl font-semibold">
            Was Tresen AI für dich erledigt
          </h2>
          <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((f) => (
              <div key={f.title} className="rounded-xl border bg-card p-5">
                <f.icon className="size-6 text-primary" aria-hidden />
                <h3 className="mt-3 font-semibold">{f.title}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{f.text}</p>
              </div>
            ))}
          </div>
        </section>

        <div className="border-t bg-muted/30">
          <Steps />
        </div>
        <Pricing plans={plans} registerHref="/registrieren" />
        <FaqSection faqs={faqs} />
        <FinalCta title="Probier es mit deinem Betrieb aus" registerHref="/registrieren" />
        <FaqJsonLd faqs={faqs} />
      </main>
      <SiteFooter branches={tiles.map((t) => ({ slug: t.slug, name: t.name }))} />
    </div>
  );
}
