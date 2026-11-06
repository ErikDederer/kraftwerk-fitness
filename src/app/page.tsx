import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Bot, CalendarCheck, Check, Hand, MessagesSquare, Megaphone, ShieldCheck } from "lucide-react";
import { Brand } from "@/components/app-shell/brand";
import { Button } from "@/components/ui/button";
import { chainMonthlyTotalCents } from "@/domain/pricing";
import { getSessionUser } from "@/server/auth/context";
import { getConfigResult } from "@/server/config";
import { createUserClient } from "@/server/supabase/clients";

export const metadata: Metadata = {
  title: { absolute: "Tresen AI – Die KI-Rezeption für Fitnessstudios" },
  description:
    "Tresen AI beantwortet Anfragen über WhatsApp, Instagram, Messenger und die Website, bucht Probetrainings und übergibt an dein Team – DSGVO-orientiert, gehostet in Deutschland.",
  robots: { index: true, follow: true },
};
export const dynamic = "force-dynamic";

const FEATURE_LABELS: Record<string, string> = {
  whatsapp: "WhatsApp",
  social_leads: "Social-Leads (Instagram, Facebook)",
  lead_assistant: "Lead-Assistent rund um die Uhr",
  trial_booking: "Probetraining-Buchung im Chat",
  all_channels: "Alle Kanäle inkl. Website-Chat",
  crm: "CRM-Anbindung",
  reactivation: "Kunden zurückholen: inaktive Mitglieder anschreiben",
  campaigns: "Kunden zurückholen: eigene Listen aus Excel",
  dashboard: "Dashboard & Kennzahlen",
};

const eur = (cents: number) => (cents / 100).toLocaleString("de-DE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });

const FEATURES = [
  { icon: MessagesSquare, title: "Alle Kanäle, eine Inbox", text: "WhatsApp, Instagram, Messenger und Website-Chat landen in einer Team-Inbox – mit Rollen und Übergabe." },
  { icon: Bot, title: "Antwortet sofort – ehrlich", text: "Die Assistentin stellt sich als KI vor und antwortet ausschließlich mit deinen hinterlegten Informationen." },
  { icon: CalendarCheck, title: "Bucht Probetrainings", text: "Freie Termine vorschlagen, nachfragen, verbindlich buchen – ohne Doppelbuchungen." },
  { icon: Hand, title: "Dein Team behält die Kontrolle", text: "Bei Vertrag, Zahlung, Beschwerden oder Gesundheit übergibt die Assistentin – und schweigt, sobald du übernimmst." },
  { icon: Megaphone, title: "Kunden zurückholen – mit Augenmaß", text: "Nur mit Einwilligung, nie nach Abmeldung, höchstens eine Nachricht pro Person und Quartal." },
  { icon: ShieldCheck, title: "Datenschutz eingebaut", text: "Hosting in Deutschland/EU, Abmeldung jederzeit, Export und Löschung pro Kontakt, Budgetgrenzen." },
];

export default async function LandingPage() {
  const cfg = getConfigResult();
  const user = cfg.ok ? await getSessionUser() : null;
  if (user) redirect("/start");
  const plans = user === null && cfg.ok ? await loadPlans() : [];

  return (
    <div className="min-h-screen bg-background">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4">
        <Brand />
        <nav aria-label="Konto" className="flex items-center gap-2">
          <Button variant="ghost" asChild>
            <Link href="/login">Anmelden</Link>
          </Button>
          <Button asChild>
            <Link href="/registrieren">Kostenlos testen</Link>
          </Button>
        </nav>
      </header>

      <main id="inhalt">
        <section className="mx-auto max-w-6xl px-4 py-16 text-center sm:py-24">
          <h1 className="mx-auto max-w-3xl text-4xl font-bold tracking-tight sm:text-5xl">Die KI-Rezeption für dein Fitnessstudio</h1>
          <p className="mx-auto mt-5 max-w-2xl text-lg text-muted-foreground">
            Tresen AI beantwortet Anfragen in Sekunden, bucht Probetrainings und holt inaktive Mitglieder zurück – über WhatsApp,
            Instagram, Messenger und deine Website. Dein Team übernimmt, wann immer es zählt.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Button size="lg" asChild>
              <Link href="/registrieren">14 Tage kostenlos testen</Link>
            </Button>
            <Button size="lg" variant="outline" asChild>
              <Link href="#preise">Preise ansehen</Link>
            </Button>
          </div>
        </section>

        <section aria-labelledby="funktionen" className="border-y bg-muted/30">
          <div className="mx-auto max-w-6xl px-4 py-16">
            <h2 id="funktionen" className="text-center text-2xl font-semibold">Was Tresen AI für dich erledigt</h2>
            <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {FEATURES.map((f) => (
                <div key={f.title} className="rounded-xl border bg-card p-5">
                  <f.icon className="size-6 text-primary" aria-hidden />
                  <h3 className="mt-3 font-semibold">{f.title}</h3>
                  <p className="mt-1 text-sm text-muted-foreground">{f.text}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section aria-labelledby="ablauf" className="mx-auto max-w-6xl px-4 py-16">
          <h2 id="ablauf" className="text-center text-2xl font-semibold">In drei Schritten startklar</h2>
          <ol className="mt-10 grid gap-6 sm:grid-cols-3">
            {[
              ["Registrieren", "Betrieb anlegen und Tarif wählen – in zwei Minuten."],
              ["Kanäle verbinden", "WhatsApp per Meta-Anmeldung, dazu Instagram, Messenger und Website-Chat."],
              ["Wissen eintragen", "Öffnungszeiten, Tarife, Regeln – im Testchat ausprobieren und loslegen."],
            ].map(([t, d], i) => (
              <li key={t} className="rounded-xl border bg-card p-5">
                <span className="grid size-8 place-items-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">{i + 1}</span>
                <h3 className="mt-3 font-semibold">{t}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{d}</p>
              </li>
            ))}
          </ol>
        </section>

        <section id="preise" aria-labelledby="preise-titel" className="border-t bg-muted/30">
          <div className="mx-auto max-w-6xl px-4 py-16">
            <h2 id="preise-titel" className="text-center text-2xl font-semibold">Preise</h2>
            <p className="mt-2 text-center text-sm text-muted-foreground">
              Monatlich kündbar, zzgl. USt. Inklusive Nutzungsbudget für WhatsApp und KI – Antworten an deine Kund·innen werden nie gestoppt.
            </p>
            <div className="mx-auto mt-10 grid max-w-4xl gap-6 md:grid-cols-2">
              {plans.map((p) => (
                <div key={p.code} className="flex flex-col rounded-2xl border bg-card p-6">
                  <h3 className="text-lg font-semibold">{p.name}</h3>
                  <p className="mt-2">
                    <span className="text-4xl font-bold tabular-nums">{eur(p.monthly_price_cents)}</span>
                    <span className="text-muted-foreground"> / Monat</span>
                  </p>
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
                    Ketten: jeder weitere Betrieb −{p.chain_discount_percent} % (z. B. 3 Betriebe: {eur(chainMonthlyTotalCents(p, 3))} / Monat)
                  </p>
                  <Button className="mt-4" asChild>
                    <Link href="/registrieren">{p.name} testen</Link>
                  </Button>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-6 text-sm text-muted-foreground">
          <span>© {new Date().getFullYear()} Tresen AI</span>
          <nav aria-label="Rechtliches" className="flex gap-4">
            <Link href="/impressum" className="hover:underline">Impressum</Link>
            <Link href="/datenschutzerklaerung" className="hover:underline">Datenschutz</Link>
            <Link href="/agb" className="hover:underline">AGB</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}

async function loadPlans() {
  const db = await createUserClient();
  const { data } = await db
    .from("plans")
    .select("code, name, description, monthly_price_cents, included_budget_cents, chain_discount_percent, features")
    .order("sort");
  return data ?? [];
}
