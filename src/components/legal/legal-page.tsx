import Link from "next/link";
import { connection } from "next/server";
import { Brand } from "@/components/app-shell/brand";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Platzhalter für Rechtstexte – die endgültigen Texte werden juristisch erstellt (HANDOFF.md H10).
 * Kontakt kommt aus LEGAL_CONTACT_EMAIL (zur Laufzeit gelesen); ohne Wert kein Verweis ins Leere.
 */
export async function LegalPage({ title }: { title: string }) {
  await connection();
  const raw = process.env.LEGAL_CONTACT_EMAIL?.trim();
  const email = raw && EMAIL_RE.test(raw) ? raw : undefined;
  return (
    <div className="min-h-screen">
      <header className="mx-auto max-w-3xl px-4 py-4">
        <Link href="/" aria-label="Zur Startseite">
          <Brand />
        </Link>
      </header>
      <main id="inhalt" className="mx-auto max-w-3xl space-y-4 px-4 py-10">
        <h1 className="text-2xl font-semibold">{title}</h1>
        <p className="rounded-lg border bg-muted p-4 text-sm">
          Dieser Text wird vor dem öffentlichen Start veröffentlicht.{" "}
          {email ? (
            <>
              Fragen beantworten wir dir gern per E-Mail:{" "}
              <a href={`mailto:${email}`} className="font-medium underline">
                {email}
              </a>
              .
            </>
          ) : (
            "Bis dahin läuft Tresen AI nur im geschlossenen Pilotbetrieb."
          )}
        </p>
      </main>
    </div>
  );
}
