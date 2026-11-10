import Link from "next/link";
import { ClipboardList, ExternalLink, Link2 } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { StaffContext } from "@/server/auth/context";
import { getInquiryCounts, listInquiries } from "@/server/queries/inquiries";
import { InquiryCard } from "./inquiry-card";

/**
 * Betriebe ohne Kalender (Handwerk, Reinigung …): statt Terminen eine Liste der Anfragen,
 * die die Assistentin im Chat aufgenommen hat. Eine Hauptaktion je Anfrage.
 */
export async function InquiriesView({ ctx, view, cursor }: { ctx: StaffContext; view: "open" | "done"; cursor: string | null }) {
  const [{ items, nextCursor }, counts] = await Promise.all([listInquiries(ctx, { view, cursor }), getInquiryCounts(ctx)]);
  const openTotal = counts.open + counts.inProgress;
  const tab = (key: "open" | "done", label: string) => (
    <Link
      href={key === "open" ? "/termine" : "/termine?ansicht=erledigt"}
      aria-current={view === key ? "page" : undefined}
      className={cn("rounded-full border px-3 py-1 text-xs font-medium", view === key ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted")}
    >
      {label}
    </Link>
  );

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader title="Anfragen" description={`Was ${ctx.assistantName} im Chat für dein Team aufgenommen hat.`} />
      <nav aria-label="Anfragen filtern" className="flex gap-1.5">
        {tab("open", openTotal > 0 ? `Offen (${openTotal})` : "Offen")}
        {tab("done", "Erledigt")}
      </nav>

      {items.length === 0 ? (
        view === "open" && !cursor ? (
          <EmptyState icon={ClipboardList} title="Keine offenen Anfragen">
            <p>Schreibt jemand sein Anliegen in den Chat, fragt {ctx.assistantName} nach Namen und Erreichbarkeit – die Anfrage landet hier.</p>
            <Button asChild size="sm" className="mt-4">
              <Link href="/assistentin">Im Testchat ausprobieren</Link>
            </Button>
          </EmptyState>
        ) : (
          <EmptyState icon={ClipboardList} title={view === "done" ? "Noch nichts erledigt" : "Keine weiteren Anfragen"} />
        )
      ) : (
        <ul className="space-y-3" aria-label="Anfragen">
          {items.map((i) => (
            <InquiryCard key={i.id} inquiry={i} />
          ))}
        </ul>
      )}

      {nextCursor && (
        <div className="flex justify-center">
          <Button asChild variant="outline" size="sm">
            <Link href={`/termine?${new URLSearchParams({ ...(view === "done" ? { ansicht: "erledigt" } : {}), vor: nextCursor })}`}>Ältere anzeigen</Link>
          </Button>
        </div>
      )}
    </div>
  );
}

/** Betrieb mit eigener Buchungssoftware: kein Kalender in Tresen – ehrlich sagen, wo gebucht wird. */
export function ExternalBookingNotice({ title, url, canEdit, bookingPlural }: { title: string; url: string; canEdit: boolean; bookingPlural: string }) {
  let host = url;
  try {
    host = new URL(url).host;
  } catch {
    /* Anzeige des vollen Werts */
  }
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader title={title} description={`${bookingPlural} laufen über deine eigene Buchungssoftware.`} />
      <EmptyState icon={Link2} title={`Deine Assistentin verschickt deinen Buchungslink (${host})`}>
        <p>Sie beantwortet Fragen aus deinem Wissen und schickt für {bookingPlural} den Link. Einen eigenen Kalender brauchst du hier nicht.</p>
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          <Button asChild size="sm">
            <a href={url} target="_blank" rel="noopener noreferrer">
              <ExternalLink aria-hidden /> Buchungsseite öffnen
            </a>
          </Button>
          {canEdit && (
            <Button asChild size="sm" variant="outline">
              <Link href="/assistentin#verhalten">Link ändern</Link>
            </Button>
          )}
        </div>
      </EmptyState>
    </div>
  );
}
