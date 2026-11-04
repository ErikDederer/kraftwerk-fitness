"use client";

import { useTransition } from "react";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { addAvailability, addTrainer, removeAvailability, setTrainerActive } from "@/server/actions/schedule";

const DAYS = ["", "Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];

type Trainer = { id: string; name: string; active: boolean; slots: { id: string; weekday: number; start: string; end: string }[] };

export function ScheduleEditor({ trainers, canEdit }: { trainers: Trainer[]; canEdit: boolean }) {
  const [pending, start] = useTransition();
  const run = (p: Promise<{ ok: boolean; error?: string }>, msg: string) =>
    start(async () => {
      const r = await p;
      if (r.ok) toast.success(msg);
      else toast.error(r.error ?? "Fehler");
    });
  return (
    <div className="space-y-3 rounded-xl border bg-card p-4 text-sm">
      {trainers.map((t) => (
        <div key={t.id} className="space-y-2 border-b pb-3 last:border-0 last:pb-0">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium">
              {t.name} {!t.active && <span className="text-xs text-muted-foreground">(inaktiv)</span>}
            </span>
            {canEdit && (
              <Button size="xs" variant="ghost" disabled={pending} onClick={() => run(setTrainerActive(t.id, !t.active), t.active ? "Deaktiviert." : "Aktiviert.")}>
                {t.active ? "Deaktivieren" : "Aktivieren"}
              </Button>
            )}
          </div>
          <ul className="flex flex-wrap gap-1.5">
            {t.slots.map((s) => (
              <li key={s.id} className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs">
                {DAYS[s.weekday]} {s.start}–{s.end}
                {canEdit && (
                  <button type="button" aria-label={`${DAYS[s.weekday]} ${s.start}–${s.end} entfernen`} disabled={pending} onClick={() => run(removeAvailability(s.id), "Zeit entfernt.")}>
                    <Trash2 className="size-3" aria-hidden />
                  </button>
                )}
              </li>
            ))}
            {t.slots.length === 0 && <li className="text-xs text-muted-foreground">keine Zeiten – nicht buchbar</li>}
          </ul>
          {canEdit && (
            <form
              className="flex flex-wrap items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                run(
                  addAvailability({ trainerId: t.id, weekday: Number(f.get("weekday")), start: String(f.get("start")), end: String(f.get("end")) }),
                  "Zeit hinzugefügt.",
                );
              }}
            >
              <div className="space-y-1">
                <Label htmlFor={`wd-${t.id}`} className="text-xs">Tag</Label>
                <select id={`wd-${t.id}`} name="weekday" className="h-8 rounded-md border bg-card px-2 text-xs" defaultValue="1">
                  {DAYS.slice(1).map((d, i) => (
                    <option key={d} value={i + 1}>{d}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label htmlFor={`st-${t.id}`} className="text-xs">von</Label>
                <Input id={`st-${t.id}`} name="start" type="time" defaultValue="10:00" className="h-8 w-28 text-xs" />
              </div>
              <div className="space-y-1">
                <Label htmlFor={`en-${t.id}`} className="text-xs">bis</Label>
                <Input id={`en-${t.id}`} name="end" type="time" defaultValue="18:00" className="h-8 w-28 text-xs" />
              </div>
              <Button size="sm" variant="outline" type="submit" disabled={pending}>Zeit hinzufügen</Button>
            </form>
          )}
        </div>
      ))}
      {canEdit && (
        <form
          className="flex items-end gap-2 border-t pt-3"
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            run(addTrainer(String(new FormData(form).get("name") ?? "")), "Trainer·in angelegt.");
            form.reset();
          }}
        >
          <div className="flex-1 space-y-1">
            <Label htmlFor="new-trainer" className="text-xs">Neue Trainer·in</Label>
            <Input id="new-trainer" name="name" maxLength={80} className="h-8" />
          </div>
          <Button size="sm" type="submit" disabled={pending}>Hinzufügen</Button>
        </form>
      )}
    </div>
  );
}
