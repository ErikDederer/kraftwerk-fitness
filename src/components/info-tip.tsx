"use client";

import { useId, useState } from "react";
import { Info } from "lucide-react";

/**
 * ⓘ „Mehr erfahren“: rechtliche/technische Details erst auf Klick (auch per Tippen auf dem Telefon).
 * Der Hinweistext daneben bleibt ein Satz.
 */
export function InfoTip({ children, label = "Mehr erfahren" }: { children: React.ReactNode; label?: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <span className="inline">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
        className="ml-1 inline-flex translate-y-0.5 items-center gap-0.5 text-muted-foreground hover:text-foreground"
      >
        <Info className="size-3.5" aria-hidden />
        <span className="sr-only">{label}</span>
      </button>
      {open && (
        <span id={id} role="note" className="mt-1 block rounded-md bg-muted px-2 py-1.5 text-xs text-muted-foreground">
          {children}
        </span>
      )}
    </span>
  );
}
