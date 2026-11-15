"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Label } from "@/components/ui/label";
import { setLeadContactDelay } from "@/server/actions/connections";

/** Leads aus Anzeigen: erst darf der Lead selbst schreiben – sonst meldet sich der Betrieb einmal. */
export function LeadContactSetting({ initial, canEdit }: { initial: number | null; canEdit: boolean }) {
  const [value, setValue] = useState(initial === null ? "off" : String(initial));
  const [pending, start] = useTransition();
  return (
    <div className="mt-4 flex items-start justify-between gap-4 border-t pt-4">
      <div>
        <Label htmlFor="lead-contact" className="font-medium">
          Leads aus Anzeigen anschreiben
        </Label>
        <p id="lead-contact-hint" className="mt-0.5 text-xs text-muted-foreground">
          Schreibt ein Lead nicht selbst, meldet sich die Assistentin einmal mit deiner freigegebenen Vorlage „lead_begruessung“ – nur mit Einwilligung aus dem Formular.
        </p>
      </div>
      <select
        id="lead-contact"
        aria-describedby="lead-contact-hint"
        className="h-8 shrink-0 rounded-md border bg-card px-2 text-sm"
        value={value}
        disabled={!canEdit || pending}
        onChange={(e) => {
          const next = e.currentTarget.value;
          const before = value;
          setValue(next);
          start(async () => {
            const r = await setLeadContactDelay(next === "off" ? null : Number(next));
            if (r.ok) toast.success("Gespeichert.");
            else {
              setValue(before);
              toast.error(r.error);
            }
          });
        }}
      >
        <option value="off">Nie</option>
        <option value="60">nach 1 Stunde</option>
        <option value="120">nach 2 Stunden</option>
        <option value="1440">am nächsten Tag</option>
      </select>
    </div>
  );
}
