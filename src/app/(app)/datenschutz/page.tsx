import type { Metadata } from "next";
import Link from "next/link";
import { Search, ShieldCheck } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { ContactPrivacyActions } from "@/components/privacy/contact-privacy-actions";
import { RetentionForm } from "@/components/privacy/retention-form";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { LIFECYCLE_LABELS, SOURCE_LABELS, type ContactSource } from "@/domain/labels";
import { formatDateTime } from "@/lib/time";
import { requireStaffPage } from "@/server/auth/context";

export const metadata: Metadata = { title: "Datenschutz" };

export default async function DatenschutzPage({ searchParams }: PageProps<"/datenschutz">) {
  const ctx = await requireStaffPage();
  const isAdmin = ctx.role === "owner" || ctx.role === "admin";
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.slice(0, 80).replace(/[%_\\]/g, "") : "";

  let query = ctx.db
    .from("contacts")
    .select("id, display_name, source, lifecycle, created_at, anonymized_at")
    .eq("studio_id", ctx.studioId)
    .order("created_at", { ascending: false })
    .limit(100);
  if (q) query = query.ilike("display_name", `%${q}%`);
  const [{ data: contacts }, { data: studio }] = await Promise.all([
    query,
    ctx.db.from("studios").select("retention_days_closed_conversations").eq("id", ctx.studioId).single(),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader title="Datenschutz" description="Auskunft, Löschung und Aufbewahrung. Alle Vorgänge werden ohne Inhalte protokolliert." />
      {!isAdmin && <p className="rounded-lg border bg-muted p-3 text-sm">Export, Anonymisierung und Fristen sind Inhaber·in oder Admin vorbehalten.</p>}

      <div className="grid gap-6 xl:grid-cols-[1fr_360px]">
        <section aria-labelledby="contacts-h" className="space-y-3">
          <h2 id="contacts-h" className="font-semibold">Kontakte</h2>
          <form role="search" action="/datenschutz" className="relative max-w-sm">
            <label htmlFor="privacy-search" className="sr-only">Kontakt suchen</label>
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input id="privacy-search" name="q" defaultValue={q} placeholder="Name suchen …" className="pl-8" />
          </form>
          <div className="overflow-x-auto rounded-xl border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead className="hidden sm:table-cell">Quelle</TableHead>
                  <TableHead className="hidden md:table-cell">Erfasst</TableHead>
                  <TableHead className="text-right"><span className="sr-only">Aktionen</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(contacts ?? []).map((c) => (
                  <TableRow key={c.id}>
                    <TableCell>
                      <span className="font-medium">{c.display_name}</span>
                      <span className="block text-xs text-muted-foreground">
                        {c.anonymized_at ? `anonymisiert ${formatDateTime(c.anonymized_at)}` : LIFECYCLE_LABELS[c.lifecycle as "lead" | "member"]}
                      </span>
                    </TableCell>
                    <TableCell className="hidden text-xs sm:table-cell">{SOURCE_LABELS[c.source as ContactSource]}</TableCell>
                    <TableCell className="hidden text-xs md:table-cell">{formatDateTime(c.created_at)}</TableCell>
                    <TableCell>{isAdmin && <ContactPrivacyActions contactId={c.id} name={c.display_name} anonymized={Boolean(c.anonymized_at)} />}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </section>

        <aside className="space-y-4">
          <section className="rounded-xl border bg-card p-4" aria-labelledby="retention-h">
            <h2 id="retention-h" className="font-semibold">Aufbewahrungsfrist</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Es gibt keine allgemeingültige Pflichtfrist – das Studio legt sie anhand seiner Zwecke und gesetzlichen Pflichten fest.
              Ohne Festlegung wird nichts automatisch gelöscht.
            </p>
            <div className="mt-3">
              <RetentionForm days={studio?.retention_days_closed_conversations ?? null} canEdit={isAdmin} />
            </div>
          </section>
          <section className="space-y-2 rounded-xl border bg-card p-4 text-xs text-muted-foreground">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <ShieldCheck className="size-4 text-primary" aria-hidden /> Grundsätze
            </h2>
            <ul className="list-disc space-y-1 pl-4">
              <li>Werbliche Nachrichten sind standardmäßig aus; eine Telefonnummer ist keine Einwilligung.</li>
              <li>Abmeldungen werden sofort wirksam und vom Server ausgewertet, nicht vom Sprachmodell.</li>
              <li>Mögliche Gesundheitsangaben werden markiert und nicht an das Modell gegeben.</li>
              <li>Protokolle enthalten keine Nachrichteninhalte oder Telefonnummern.</li>
            </ul>
            <p>
              Details: <Link href="https://github.com/ErikDederer/kraftwerk-fitness/blob/dev/docs/PRIVACY.md" className="underline">docs/PRIVACY.md</Link>
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}
