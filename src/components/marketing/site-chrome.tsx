import Link from "next/link";
import { LEGAL_DOCS } from "@/domain/legal";
import { Brand } from "@/components/app-shell/brand";
import { Button } from "@/components/ui/button";

/** Kopf der öffentlichen Seiten: Marke, Anmelden, eine Hauptaktion. */
export function SiteHeader({ registerHref = "/registrieren" }: { registerHref?: string }) {
  return (
    <header className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-4">
      <Link href="/" aria-label="Tresen AI – Startseite" className="rounded-md">
        <Brand compact />
      </Link>
      <nav aria-label="Konto" className="flex items-center gap-1 sm:gap-2">
        <Button variant="ghost" asChild>
          <Link href="/login">Anmelden</Link>
        </Button>
        <Button asChild>
          <Link href={registerHref}>Kostenlos testen</Link>
        </Button>
      </nav>
    </header>
  );
}

export function SiteFooter({ branches }: { branches?: { slug: string; name: string }[] }) {
  return (
    <footer className="border-t">
      {branches && branches.length > 0 && (
        <nav aria-label="Branchen" className="mx-auto max-w-6xl px-4 pt-8">
          <h2 className="text-sm font-semibold">Tresen AI für deine Branche</h2>
          <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted-foreground">
            {branches.map((b) => (
              <li key={b.slug}>
                <Link href={`/${b.slug}`} className="inline-flex min-h-6 items-center hover:text-foreground hover:underline">
                  {b.name}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-6 text-sm text-muted-foreground">
        <span>© {new Date().getFullYear()} Tresen AI · Daten in der EU (Frankfurt) gespeichert</span>
        <nav aria-label="Rechtliches">
          <ul className="flex flex-wrap gap-x-4 gap-y-1">
            {LEGAL_DOCS.map((d) => (
              <li key={d.slug}>
                <Link href={d.path} className="inline-flex min-h-6 items-center hover:underline">
                  {d.short}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </footer>
  );
}
