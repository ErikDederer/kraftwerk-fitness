"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { FastForward, FlaskConical, LoaderCircle, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { resetDemo } from "@/server/actions/demo";
import { simulate24Hours } from "@/server/actions/membership";

/** Alle Demo-Aktionen an einem Ort – nur im Demo-Modus sichtbar. */
export function DemoMenu({ canReset }: { canReset: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();

  const simulate = () =>
    start(async () => {
      const r = await simulate24Hours();
      if (!r.ok) return void toast.error(r.error);
      const d = r.data!;
      const parts = [
        `${d.sent} gesendet`,
        d.cancelled ? `${d.cancelled} storniert` : null,
        d.skipped ? `${d.skipped} zur Prüfung ans Team` : null,
        d.paused ? `${d.paused} pausiert` : null,
      ].filter(Boolean);
      toast.success(`Erinnerungen verarbeitet: ${parts.join(", ")}.`);
      router.refresh();
    });

  const reset = () => {
    if (!window.confirm("Alle Demo-Daten auf den Ausgangszustand zurücksetzen?")) return;
    start(async () => {
      const r = await resetDemo();
      if (!r.ok) return void toast.error(r.error);
      toast.success("Demo zurückgesetzt.");
      router.push("/start");
      router.refresh();
    });
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="w-full justify-start text-muted-foreground" disabled={pending}>
          {pending ? <LoaderCircle className="animate-spin" aria-hidden /> : <FlaskConical aria-hidden />} Demo-Menü
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="top" className="min-w-60">
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Nur in der Demo – nichts wird wirklich verschickt</DropdownMenuLabel>
        <DropdownMenuItem onSelect={simulate}>
          <FastForward aria-hidden /> 24 Stunden simulieren
        </DropdownMenuItem>
        {canReset && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={reset}>
              <RotateCcw aria-hidden /> Demo zurücksetzen
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
