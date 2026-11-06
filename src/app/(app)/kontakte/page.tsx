import type { Metadata } from "next";
import { branchView } from "@/server/branches";
import Link from "next/link";
import { ArrowLeft, ChevronRight, Search, Users } from "lucide-react";
import { ContactPanel } from "@/components/contacts/contact-panel";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Input } from "@/components/ui/input";
import { MEMBERSHIP_LABELS, SOURCE_LABELS, lifecycleLabel, type ContactSource } from "@/domain/labels";
import { cn } from "@/lib/utils";
import { requireStaffPage } from "@/server/auth/context";
import { getContactDetail, listContacts, parseContactFilter, type ContactFilter } from "@/server/queries/contacts";

export async function generateMetadata(): Promise<Metadata> {
  const ctx = await requireStaffPage();
  return { title: ctx.branch.vocabulary.customer_plural };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const filterLabels = (customer: string): Record<ContactFilter, string> => ({
  all: "Alle",
  lead: "Interessent·in",
  member: customer,
  sent: "Link gesendet",
  unknown: "Status unklar",
  completed: "Anmeldung abgeschlossen",
});
/** Sichtbare Filter; „abgeschlossen“ erscheint nur, wenn er per Link (z. B. von „Start“) gewählt wurde. */
const VISIBLE: ContactFilter[] = ["all", "lead", "member", "sent", "unknown"];
const VISIBLE_WITHOUT_SIGNUP: ContactFilter[] = ["all", "lead", "member"];

export default async function KontaktePage({ searchParams }: PageProps<"/kontakte">) {
  const ctx = await requireStaffPage();
  const isAdmin = ctx.role === "owner" || ctx.role === "admin";
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.slice(0, 80) : "";
  const filter = parseContactFilter(sp.status);
  const days = filter === "completed" && sp.tage === "30" ? 30 : undefined;
  const selectedId = typeof sp.k === "string" && UUID_RE.test(sp.k) ? sp.k : undefined;

  const [{ rows, counts }, detail] = await Promise.all([
    listContacts(ctx, { q: q || undefined, filter, days }),
    selectedId ? getContactDetail(ctx, selectedId) : Promise.resolve(null),
  ]);
  const params = (over: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const base = { q: q || undefined, status: filter === "all" ? undefined : filter, tage: days ? String(days) : undefined, ...over };
    for (const [k, v] of Object.entries(base)) if (v) p.set(k, v);
    const s = p.toString();
    return s ? `/kontakte?${s}` : "/kontakte";
  };
  const v = ctx.branch.vocabulary;
  const FILTER_LABELS = filterLabels(v.customer);
  const visible = ctx.branch.features.membership_flow ? VISIBLE : VISIBLE_WITHOUT_SIGNUP;
  const filters = filter === "completed" ? [...visible, "completed" as const] : visible;

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className={cn(detail && "hidden lg:block")}>
        <PageHeader
          title={v.customer_plural}
          description={`Alle Interessent·innen und ${v.customer_plural} an einem Ort.`}
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
        <section aria-label="Kontaktliste" className={cn("min-w-0 space-y-3", detail && "hidden lg:block")}>
          <form role="search" action="/kontakte" className="relative max-w-sm">
            <label htmlFor="contact-search" className="sr-only">
              Kontakt suchen
            </label>
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input id="contact-search" name="q" defaultValue={q} placeholder="Name suchen …" className="pl-8" />
            {filter !== "all" && <input type="hidden" name="status" value={filter} />}
          </form>

          <nav aria-label="Kontakte filtern" className="flex flex-wrap gap-1.5">
            {filters.map((f) => (
              <Link
                key={f}
                href={params({ status: f === "all" ? undefined : f, tage: f === "completed" ? (days ? String(days) : undefined) : undefined, k: undefined })}
                aria-current={filter === f ? "true" : undefined}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs font-medium",
                  filter === f ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted",
                )}
              >
                {FILTER_LABELS[f]}
                {f === "completed" && days ? ` · letzte ${days} Tage` : ""} ({counts[f]})
              </Link>
            ))}
          </nav>

          {rows.length === 0 ? (
            <EmptyState icon={Users} title={q || filter !== "all" ? "Niemand gefunden" : "Noch keine Kontakte"}>
              {q || filter !== "all" ? "Probier einen anderen Filter oder Namen." : "Sobald jemand schreibt, erscheint die Person hier."}
            </EmptyState>
          ) : (
            <ul aria-label="Kontakte" className="divide-y rounded-xl border bg-card">
              {rows.map((r) => (
                <li key={r.id}>
                  <Link
                    href={params({ k: r.id })}
                    aria-current={selectedId === r.id ? "true" : undefined}
                    className={cn("flex items-center gap-3 px-4 py-3 hover:bg-muted/50", selectedId === r.id && "bg-accent/60")}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{r.name}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {r.anonymized ? "anonymisiert" : lifecycleLabel(r.lifecycle, v)}
                        {r.membership && r.membership !== "not_sent" && ` · ${MEMBERSHIP_LABELS[r.membership]}`}
                        {` · ${SOURCE_LABELS[r.source as ContactSource] ?? r.source}`}
                      </span>
                    </span>
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <aside aria-label="Kontaktkarte" className={cn("min-w-0 rounded-xl border bg-card", !detail && "hidden lg:block")}>
          {detail ? (
            <>
              <Link href={params({ k: undefined })} className="flex items-center gap-1.5 border-b px-4 py-2.5 text-sm text-muted-foreground hover:text-foreground lg:hidden">
                <ArrowLeft className="size-4" aria-hidden /> Zurück zur Liste
              </Link>
              <ContactPanel detail={detail} isAdmin={isAdmin} isDemo={ctx.config.isDemo} branch={branchView(ctx.branch)} />
            </>
          ) : (
            <p className="p-6 text-sm text-muted-foreground">{selectedId ? "Kontakt nicht gefunden." : "Wähle links einen Kontakt, um Details zu sehen."}</p>
          )}
        </aside>
      </div>
    </div>
  );
}
