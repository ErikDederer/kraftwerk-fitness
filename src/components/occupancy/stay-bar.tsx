"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Bot, FlaskConical, MessagesSquare, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useVocabulary } from "@/components/branch/branch-provider";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { cancelBooking } from "@/server/actions/calendar";

export type StayBarData = {
  id: string;
  contactName: string;
  resourceName: string;
  /** „Do., 12.11. – Sa., 14.11. (2 Nächte)“ */
  period: string;
  partySize: number;
  isTest: boolean;
  createdBy: string;
  conversationId: string | null;
};

/**
 * Ein Aufenthalt im Belegungsplan (Balken) bzw. in der mobilen Liste (Zeile).
 * Klick öffnet die Details mit genau einer Aktion: absagen.
 */
export function StayBar({ stay, colorClass, style, variant }: { stay: StayBarData; colorClass: string; style?: React.CSSProperties; variant: "bar" | "row" }) {
  const v = useVocabulary();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const label = `${stay.contactName}, ${stay.resourceName}, ${stay.period}${stay.isTest ? ", Testbuchung" : ""}`;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {variant === "bar" ? (
          <button
            type="button"
            style={style}
            aria-label={label}
            title={label}
            className={cn(
              "absolute inset-y-1 flex items-center gap-1 overflow-hidden rounded-md border px-1.5 text-left text-xs font-medium shadow-xs transition hover:z-10 hover:brightness-95 focus-visible:z-10",
              stay.isTest ? "border-dashed border-muted-foreground/60 bg-muted text-muted-foreground" : colorClass,
            )}
          >
            {stay.isTest && <FlaskConical className="size-3 shrink-0" aria-hidden />}
            <span className="truncate">{stay.isTest ? `Test · ${stay.contactName}` : stay.contactName}</span>
          </button>
        ) : (
          <button type="button" aria-label={label} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-muted/50">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{stay.contactName}</span>
              <span className="block truncate text-xs text-muted-foreground">
                {stay.resourceName} · {stay.period}
              </span>
            </span>
            {stay.isTest && (
              <span className="inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
                <FlaskConical className="size-3" aria-hidden /> Test
              </span>
            )}
          </button>
        )}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{stay.contactName}</DialogTitle>
          <DialogDescription>{stay.period}</DialogDescription>
        </DialogHeader>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
          <dt className="text-muted-foreground">{v.resource}</dt>
          <dd>{stay.resourceName}</dd>
          {stay.partySize > 1 && (
            <>
              <dt className="text-muted-foreground">Personen</dt>
              <dd>{stay.partySize}</dd>
            </>
          )}
          <dt className="text-muted-foreground">Gebucht durch</dt>
          <dd className="flex items-center gap-1">
            {stay.createdBy === "assistant" ? (
              <>
                <Bot className="size-3.5" aria-hidden /> Assistentin (Chat)
              </>
            ) : (
              "Team"
            )}
          </dd>
        </dl>
        {stay.isTest && <p className="rounded-md bg-muted px-3 py-2 text-sm text-muted-foreground">Testbuchung aus dem Testchat – blockiert nichts Echtes und verschwindet nach 24 Stunden.</p>}
        <DialogFooter className="gap-2 sm:justify-between">
          {stay.conversationId ? (
            <Button variant="outline" asChild>
              <Link href={`/gespraeche?c=${stay.conversationId}`}>
                <MessagesSquare aria-hidden /> Zum Gespräch
              </Link>
            </Button>
          ) : (
            <span />
          )}
          <Button
            variant="destructive"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await cancelBooking(stay.id);
                if (r.ok) {
                  toast.success(stay.isTest ? "Testbuchung entfernt." : `${v.booking} abgesagt. Bitte die Person informieren.`);
                  setOpen(false);
                  router.refresh();
                } else toast.error(r.error);
              })
            }
          >
            <Trash2 aria-hidden /> {v.booking} absagen
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
