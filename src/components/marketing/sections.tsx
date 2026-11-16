import Link from "next/link";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Faq } from "@/domain/landing";
import { chainMonthlyTotalCents } from "@/domain/pricing";
import type { PublicPlan } from "@/server/landing";

const eur = (cents: number) => (cents / 100).toLocaleString("de-DE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });

/** Branchenneutrale Bezeichnungen der Tarif-Bausteine (plans.features). */
const FEATURE_LABELS: Record<string, string> = {
  whatsapp: "WhatsApp",
  social_leads: "Instagram & Facebook Messenger",
  lead_assistant: "Assistentin rund um die Uhr",
  trial_booking: "Buchungen direkt im Chat",
  all_channels: "Alle Kanäle inkl. Website-Chat",
  crm: "Anbindung an deine Branchensoftware",
  reactivation: "Kund·innen zurückholen",
  campaigns: "Eigene Listen aus Excel anschreiben",
  dashboard: "Kennzahlen & Ersparnis",
};

export function Pricing({ plans, registerHref }: { plans: PublicPlan[]; registerHref: string }) {
  if (plans.length === 0) return null;
  return (
    <section id="preise" aria-labelledby="preise-titel" className="border-t bg-muted/30">
      <div className="mx-auto max-w-6xl px-4 py-16">
        <h2 id="preise-titel" className="text-center text-2xl font-semibold">
          Preise
        </h2>
        <p className="mx-auto mt-2 max-w-2xl text-center text-sm text-muted-foreground">
          <strong className="font-semibold text-foreground">Angebot nur für Unternehmer (§ 14 BGB).</strong> 14 Tage kostenlos, monatlich kündbar, zzgl. USt. Inklusive Nutzungsbudget für WhatsApp und KI – Antworten an deine Kund·innen werden nie gestoppt.
        </p>
        <div className="mx-auto mt-10 grid max-w-4xl gap-6 md:grid-cols-2">
          {plans.map((p) => (
            <div key={p.code} className="flex flex-col rounded-2xl border bg-card p-6">
              <h3 className="text-lg font-semibold">{p.name}</h3>
              <p className="mt-2">
                <span className="text-4xl font-bold tabular-nums">{eur(p.monthly_price_cents)}</span>
                <span className="text-muted-foreground"> / Monat</span>
              </p>
              <p className="text-xs text-muted-foreground">zzgl. USt. · Angebot nur für Unternehmer</p>
              <p className="mt-1 text-sm text-muted-foreground">{p.description}</p>
              <ul className="mt-4 flex-1 space-y-1.5 text-sm">
                {p.features.map((f) => (
                  <li key={f} className="flex gap-2">
                    <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden /> {FEATURE_LABELS[f] ?? f}
                  </li>
                ))}
                <li className="flex gap-2">
                  <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden /> Nutzungsbudget bis {eur(p.included_budget_cents)} inklusive
                </li>
              </ul>
              <p className="mt-4 text-xs text-muted-foreground">
                Mehrere Standorte: jeder weitere −{p.chain_discount_percent} % (z. B. 3 Betriebe: {eur(chainMonthlyTotalCents(p, 3))} / Monat)
              </p>
              <Button className="mt-4" asChild>
                <Link href={registerHref}>{p.name} 14 Tage testen</Link>
              </Button>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/** Häufige Fragen – aufklappbar ohne JavaScript; die Antworten stehen für Suchmaschinen im HTML. */
export function FaqSection({ faqs }: { faqs: Faq[] }) {
  return (
    <section aria-labelledby="faq-titel" className="mx-auto max-w-3xl px-4 py-16">
      <h2 id="faq-titel" className="text-center text-2xl font-semibold">
        Häufige Fragen
      </h2>
      <div className="mt-8 divide-y rounded-2xl border bg-card">
        {faqs.map((f) => (
          <details key={f.q} className="group px-5 py-4">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-medium">
              {f.q}
              <span aria-hidden className="text-xl leading-none text-muted-foreground transition group-open:rotate-45">
                +
              </span>
            </summary>
            <p className="mt-2 text-sm text-muted-foreground">{f.a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

export function Steps() {
  const steps = [
    ["Branche wählen", "Registrieren und sagen, was für ein Betrieb du bist – Begriffe, Fragen und Vorlagen passen sich an."],
    ["Fragen beantworten", "Öffnungszeiten, Preise, Regeln: ein kurzer Fragebogen mit Beispielen. Direkt daneben testest du im Chat."],
    ["Kanäle verbinden", "WhatsApp, Instagram, Messenger und Website-Chat per Klick. Ab dann antwortet deine Assistentin."],
  ];
  return (
    <section aria-labelledby="ablauf" className="mx-auto max-w-6xl px-4 py-16">
      <h2 id="ablauf" className="text-center text-2xl font-semibold">
        In 15 Minuten startklar
      </h2>
      <ol className="mt-10 grid gap-6 sm:grid-cols-3">
        {steps.map(([t, d], i) => (
          <li key={t} className="rounded-xl border bg-card p-5">
            <span className="grid size-8 place-items-center rounded-full bg-primary text-sm font-semibold text-primary-foreground" aria-hidden>
              {i + 1}
            </span>
            <h3 className="mt-3 font-semibold">{t}</h3>
            <p className="mt-1 text-sm text-muted-foreground">{d}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function FinalCta({ title, registerHref }: { title: string; registerHref: string }) {
  return (
    <section className="border-t">
      <div className="mx-auto max-w-3xl px-4 py-16 text-center">
        <h2 className="text-2xl font-semibold">{title}</h2>
        <p className="mt-2 text-muted-foreground">14 Tage kostenlos, ohne Zahlungsdaten. Du kannst alles erst im Testchat ausprobieren.</p>
        <Button size="lg" className="mt-6" asChild>
          <Link href={registerHref}>Jetzt kostenlos testen</Link>
        </Button>
      </div>
    </section>
  );
}

/** Strukturierte Daten (FAQPage) für Suchmaschinen. */
export function FaqJsonLd({ faqs }: { faqs: Faq[] }) {
  const json = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
  };
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(json).replace(/</g, "\\u003c") }} />;
}
