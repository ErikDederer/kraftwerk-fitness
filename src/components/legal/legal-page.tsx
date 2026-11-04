import Link from "next/link";
import { Brand } from "@/components/app-shell/brand";

/** Platzhalter für Rechtstexte – die endgültigen Texte werden juristisch erstellt (HANDOFF.md H10). */
export function LegalPage({ title }: { title: string }) {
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
          Dieser Text wird vor dem öffentlichen Start veröffentlicht. Bei Fragen erreichen Sie uns über die Kontaktdaten im Impressum.
        </p>
      </main>
    </div>
  );
}
