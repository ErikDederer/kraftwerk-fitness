"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { CircleCheck, CircleHelp, ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { confirmMembership, simulateUnknownStatus } from "@/server/actions/membership";

export function MembershipRowActions({ id, token, status, isDemo }: { id: string; token: string; status: string; isDemo: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, msg: string) =>
    start(async () => {
      const r = await fn();
      if (r.ok) {
        toast.success(msg);
        router.refresh();
      } else toast.error(r.error ?? "Fehler");
    });
  return (
    <div className="flex justify-end gap-1 whitespace-nowrap">
      {isDemo && status !== "completed" && (
        <Button size="xs" variant="ghost" asChild>
          <a href={`/mitgliedschaft/${token}`} target="_blank" rel="noopener noreferrer">
            <ExternalLink aria-hidden /> Demo-Seite
          </a>
        </Button>
      )}
      {isDemo && status === "sent" && (
        <Button size="xs" variant="ghost" disabled={pending} onClick={() => run(() => simulateUnknownStatus(id), "Status auf „unbekannt“ gesetzt.")}>
          <CircleHelp aria-hidden /> Unklare Rückmeldung
        </Button>
      )}
      {(status === "sent" || status === "unknown") && (
        <Button
          size="xs"
          variant="outline"
          disabled={pending}
          onClick={() => {
            if (window.confirm("Abschluss nach Prüfung beim Anbieter bestätigen?")) run(() => confirmMembership(id), "Abschluss bestätigt.");
          }}
        >
          <CircleCheck aria-hidden /> Abschluss bestätigen
        </Button>
      )}
    </div>
  );
}
