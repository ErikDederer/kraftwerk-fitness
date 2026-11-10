"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Check, FlaskConical, MessagesSquare, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { INQUIRY_STATUS_LABEL, type InquiryStatus } from "@/domain/leads";
import { formatBerlin } from "@/lib/time";
import { cn } from "@/lib/utils";
import { setInquiryStatus } from "@/server/actions/inquiries";
import type { InquiryItem } from "@/server/queries/inquiries";

/** Dieselben Statusfarben wie überall: orange = wartet auf dich, blau = beim Team, grau = erledigt. */
const DOT: Record<InquiryStatus, string> = { new: "bg-status-team-required", in_progress: "bg-status-team-active", done: "bg-status-closed" };
const TEXT: Record<InquiryStatus, string> = { new: "text-status-team-required", in_progress: "text-status-team-active", done: "text-muted-foreground" };

/** Eine Anfrage: Anliegen groß, Angaben darunter, genau eine Hauptaktion. */
export function InquiryCard({ inquiry }: { inquiry: InquiryItem }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const set = (status: InquiryStatus, message: string) =>
    start(async () => {
      const r = await setInquiryStatus(inquiry.id, status);
      if (r.ok) {
        toast.success(message);
        router.refresh();
      } else toast.error(r.error);
    });
  const topic = inquiry.lines.find((l) => l.key === "topic");
  const rest = inquiry.lines.filter((l) => l.key !== "topic" && l.key !== "name");

  return (
    <li className="rounded-xl border bg-card p-4" aria-label={`Anfrage von ${inquiry.contactName}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 className="min-w-0 truncate font-semibold">{inquiry.contactName}</h2>
        <div className="flex items-center gap-3 text-xs">
          {inquiry.isTest && (
            <span className="inline-flex items-center gap-1 text-muted-foreground">
              <FlaskConical className="size-3" aria-hidden /> Test
            </span>
          )}
          <span className={cn("inline-flex items-center gap-1.5 font-medium whitespace-nowrap", TEXT[inquiry.status])}>
            <span className={cn("size-1.5 rounded-full", DOT[inquiry.status])} aria-hidden />
            {INQUIRY_STATUS_LABEL[inquiry.status]}
          </span>
          <time dateTime={inquiry.createdAt} className="whitespace-nowrap text-muted-foreground">
            {formatBerlin(new Date(inquiry.createdAt), "dd.MM. HH:mm")}
          </time>
        </div>
      </div>

      {topic ? (
        <p className="mt-2 text-sm whitespace-pre-line">{topic.value}</p>
      ) : (
        inquiry.lines.length === 0 && <p className="mt-2 text-sm text-muted-foreground">Angaben wurden gelöscht.</p>
      )}
      {rest.length > 0 && (
        <dl className="mt-3 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
          {rest.map((l) => (
            <div key={l.key} className="flex min-w-0 gap-2">
              <dt className="shrink-0 text-muted-foreground">{l.label}:</dt>
              <dd className="min-w-0 break-words">{l.value}</dd>
            </div>
          ))}
        </dl>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        {inquiry.status === "new" && (
          <Button size="sm" disabled={pending} onClick={() => set("in_progress", "Anfrage ist in Arbeit.")}>
            Übernehmen
          </Button>
        )}
        {inquiry.status === "in_progress" && (
          <Button size="sm" disabled={pending} onClick={() => set("done", "Anfrage erledigt.")}>
            <Check aria-hidden /> Erledigt
          </Button>
        )}
        {inquiry.status === "done" && (
          <Button size="sm" variant="outline" disabled={pending} onClick={() => set("in_progress", "Anfrage ist wieder offen.")}>
            <Undo2 aria-hidden /> Wieder öffnen
          </Button>
        )}
        {inquiry.conversationId && (
          <Button size="sm" variant="ghost" asChild>
            <Link href={`/gespraeche?c=${inquiry.conversationId}`}>
              <MessagesSquare aria-hidden /> Gespräch öffnen
            </Link>
          </Button>
        )}
        {inquiry.status === "new" && (
          <Button size="sm" variant="ghost" className="ml-auto text-muted-foreground" disabled={pending} onClick={() => set("done", "Anfrage erledigt.")}>
            Direkt erledigt
          </Button>
        )}
      </div>
    </li>
  );
}
