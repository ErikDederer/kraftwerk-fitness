"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { setWeeklyReport } from "@/server/actions/connections";

export function WeeklyReportToggle({ initial, canEdit }: { initial: boolean; canEdit: boolean }) {
  const [on, setOn] = useState(initial);
  const [pending, start] = useTransition();
  return (
    <div className="mt-4 flex items-start justify-between gap-4 border-t pt-4">
      <div>
        <Label htmlFor="weekly-report" className="font-medium">
          Wochenbericht per E-Mail
        </Label>
        <p id="weekly-report-hint" className="mt-0.5 text-xs text-muted-foreground">
          Montags: Gespräche, Buchungen, gesparte Zeit und was auf dein Team wartet – ohne Namen von Kund·innen.
        </p>
      </div>
      <Switch
        id="weekly-report"
        aria-describedby="weekly-report-hint"
        checked={on}
        disabled={!canEdit || pending}
        onCheckedChange={(v) => {
          setOn(v);
          start(async () => {
            const r = await setWeeklyReport(v);
            if (r.ok) toast.success(v ? "Du bekommst montags den Wochenbericht." : "Wochenbericht abbestellt.");
            else {
              setOn(!v);
              toast.error(r.error);
            }
          });
        }}
      />
    </div>
  );
}
