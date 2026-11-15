"use client";

import Link from "next/link";
import { useVocabulary } from "@/components/branch/branch-provider";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Bot, MessagesSquare, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { formatBerlin } from "@/lib/time";
import { cn } from "@/lib/utils";
import { cancelBooking } from "@/server/actions/calendar";
import type { CalendarBooking } from "@/server/queries/calendar";

const DEPOSIT_LABEL: Record<string, string> = {
  open: "offen – reserviert bis zur Zahlung",
  paid: "bezahlt",
  paid_late: "zu spät bezahlt – bitte erstatten oder neuen Termin anbieten",
  expired: "nicht bezahlt",
  cancelled: "entfällt",
};

export function BookingBlock({
  appt,
  resourceName,
  colorClass,
  style,
  compact,
  short,
}: {
  appt: CalendarBooking;
  resourceName: string;
  colorClass: string;
  style?: React.CSSProperties;
  compact?: boolean;
  /** Kurzer Termin im Raster: einzeilige Darstellung */
  short?: boolean;
}) {
  const v = useVocabulary();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const startsAt = new Date(appt.startsAt);
  const endsAt = new Date(appt.endsAt);
  const time = `${formatBerlin(startsAt, "HH:mm")}–${formatBerlin(endsAt, "HH:mm")}`;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button
          type="button"
          style={style}
          className={cn(
            "overflow-hidden rounded-md border-l-4 px-1.5 py-0.5 text-left text-xs leading-tight shadow-xs transition hover:z-10 hover:brightness-95 focus-visible:z-10",
            colorClass,
            compact ? "w-full py-1.5" : "absolute",
          )}
          title={`${time} · ${appt.contactName} · ${appt.serviceName} · ${resourceName}`}
          aria-label={`${appt.serviceName} mit ${appt.contactName}, ${time}, ${resourceName}`}
        >
          {/* Erst Uhrzeit und Name – das ist, was man im Raster sucht */}
          <span className="block truncate">
            <span className="font-semibold tabular-nums">{formatBerlin(startsAt, "HH:mm")}</span> {appt.contactName}
          </span>
          {(!short || compact) && (
            <span className="block truncate opacity-80">
              {appt.serviceName} · {resourceName.split(" ")[0]}
              {appt.partySize > 1 && ` · ${appt.partySize} P.`}
              {appt.deposit?.status === "open" && " · Anzahlung offen"}
            </span>
          )}
        </button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{appt.serviceName}</DialogTitle>
          <DialogDescription>
            {formatBerlin(startsAt, "EEEE, d. MMMM yyyy")} · {time} Uhr
          </DialogDescription>
        </DialogHeader>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
          <dt className="text-muted-foreground">{v.customer}</dt>
          <dd>{appt.contactName}</dd>
          <dt className="text-muted-foreground">{v.resource}</dt>
          <dd>{resourceName}</dd>
          {appt.partySize > 1 && (
            <>
              <dt className="text-muted-foreground">Personen</dt>
              <dd>{appt.partySize}</dd>
            </>
          )}
          {appt.deposit && (
            <>
              <dt className="text-muted-foreground">Anzahlung</dt>
              <dd>
                {(appt.deposit.amountCents / 100).toLocaleString("de-DE", { style: "currency", currency: "EUR" })} ·{" "}
                {DEPOSIT_LABEL[appt.deposit.status] ?? appt.deposit.status}
              </dd>
            </>
          )}
          <dt className="text-muted-foreground">Gebucht durch</dt>
          <dd className="flex items-center gap-1">
            {appt.createdBy === "assistant" ? (
              <>
                <Bot className="size-3.5" aria-hidden /> Assistentin (Chat)
              </>
            ) : (
              "Team"
            )}
          </dd>
        </dl>
        <DialogFooter className="gap-2 sm:justify-between">
          {appt.conversationId ? (
            <Button variant="outline" asChild>
              <Link href={`/gespraeche?c=${appt.conversationId}`}>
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
                const r = await cancelBooking(appt.id);
                if (r.ok) {
                  toast.success(`${v.booking} abgesagt. Bitte die Person informieren.`);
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
