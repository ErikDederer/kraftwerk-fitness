import Link from "next/link";
import { connection } from "next/server";
import { Brand } from "@/components/app-shell/brand";
import { LEGAL_DOCS, legalDoc, type LegalSlug } from "@/domain/legal";
import { Markdown } from "@/lib/markdown";
import { readLegalText } from "@/server/legal";

/** Rechtstext aus content/legal/<slug>.md – Entwürfe sind als solche gekennzeichnet (Hinweis steht im Text selbst). */
export async function LegalPage({ slug }: { slug: LegalSlug }) {
  await connection();
  const { markdown } = await readLegalText(slug);
  const current = legalDoc(slug);
  return (
    <div className="min-h-screen">
      <header className="mx-auto max-w-3xl px-4 py-4">
        <Link href="/" aria-label="Zur Startseite">
          <Brand />
        </Link>
      </header>
      <main id="inhalt" className="mx-auto max-w-3xl px-4 py-10">
        <Markdown source={markdown} />
      </main>
      <footer className="mx-auto max-w-3xl border-t px-4 py-6 text-sm text-muted-foreground">
        <nav aria-label="Rechtliches">
          <ul className="flex flex-wrap gap-x-4 gap-y-1">
            {LEGAL_DOCS.map((d) => (
              <li key={d.slug}>
                <Link href={d.path} aria-current={d.slug === current.slug ? "page" : undefined} className="inline-flex min-h-6 items-center hover:underline aria-[current=page]:font-medium aria-[current=page]:text-foreground">
                  {d.short}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </footer>
    </div>
  );
}

export async function legalMetadata(slug: LegalSlug) {
  const { draft } = await readLegalText(slug);
  return { title: legalDoc(slug).title, alternates: { canonical: legalDoc(slug).path }, robots: draft ? { index: false, follow: true } : undefined };
}
