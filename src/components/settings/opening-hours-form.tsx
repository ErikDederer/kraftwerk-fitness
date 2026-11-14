"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { FEDERAL_STATES } from "@/domain/opening";
import { addClosure, removeClosure, saveOpeningHours } from "@/server/actions/opening";

const WEEKDAYS = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];

export type ClosureItem = { id: string; label: string; period: string };

export function OpeningHoursForm({
  initialDays,
  initialState,
  initialClosedOnHolidays,
  closures,
  status,
  canEdit,
}: {
  initialDays: string[];
  initialState: string;
  initialClosedOnHolidays: boolean;
  closures: ClosureItem[];
  /** „Stand jetzt: …“ – so sagt es die Assistentin */
  status: string | null;
  canEdit: boolean;
}) {
  const router = useRouter();
  const [days, setDays] = useState(initialDays);
  const [state, setState] = useState(initialState);
  const [holidays, setHolidays] = useState(initialClosedOnHolidays);
  const [pending, start] = useTransition();

  const save = () =>
    start(async () => {
      const r = await saveOpeningHours({ days, federalState: state, closedOnHolidays: holidays });
      if (r.ok) {
        toast.success("Öffnungszeiten gespeichert.");
        router.refresh();
      } else toast.error(r.error);
    });

  return (
    <div className="space-y-5">
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <p id="hours-hint" className="text-sm text-muted-foreground">
          Schreib je Tag einfach die Zeit, zum Beispiel <span className="font-medium text-foreground">9-18</span> oder mit Pause{" "}
          <span className="font-medium text-foreground">11:30-14:30, 17:30-22</span>. Leer = geschlossen.
        </p>
        <div className="grid gap-2 sm:grid-cols-2">
          {WEEKDAYS.map((name, i) => (
            <div key={name} className="flex items-center gap-2">
              <Label htmlFor={`hours-${i}`} className="w-24 shrink-0 text-sm">
                {name}
              </Label>
              <Input
                id={`hours-${i}`}
                value={days[i]}
                onChange={(e) => setDays(days.map((d, j) => (j === i ? e.currentTarget.value : d)))}
                placeholder="geschlossen"
                disabled={!canEdit}
                aria-describedby="hours-hint"
                className="min-w-0 flex-1"
                autoComplete="off"
              />
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 pt-1">
          <div className="flex items-center gap-2">
            <Label htmlFor="federal-state" className="text-sm">
              Bundesland
            </Label>
            <select
              id="federal-state"
              value={state}
              onChange={(e) => setState(e.currentTarget.value)}
              disabled={!canEdit}
              className="h-8 rounded-md border bg-card px-2 text-sm"
            >
              <option value="">nur bundesweite Feiertage</option>
              {Object.entries(FEDERAL_STATES).map(([code, name]) => (
                <option key={code} value={code}>
                  {name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-2">
            <Switch id="closed-on-holidays" checked={holidays} onCheckedChange={setHolidays} disabled={!canEdit} />
            <Label htmlFor="closed-on-holidays" className="text-sm">
              An Feiertagen geschlossen
            </Label>
          </div>
        </div>
        {canEdit && (
          <Button type="submit" size="sm" disabled={pending}>
            Öffnungszeiten speichern
          </Button>
        )}
        {status && (
          <p className="rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground" aria-live="polite">
            So sagt es die Assistentin: {status}
          </p>
        )}
      </form>

      <section aria-labelledby="closures-h" className="space-y-2 border-t pt-4">
        <h3 id="closures-h" className="text-sm font-medium">
          Geschlossene Tage (Betriebsferien, Brückentage)
        </h3>
        {closures.length === 0 ? (
          <p className="text-sm text-muted-foreground">Noch nichts eingetragen.</p>
        ) : (
          <ul className="divide-y text-sm" aria-label="Geschlossene Tage">
            {closures.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-3 py-1.5">
                <span>
                  {c.period} <span className="text-muted-foreground">· {c.label}</span>
                </span>
                {canEdit && (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={pending}
                    aria-label={`${c.label} ${c.period} entfernen`}
                    onClick={() =>
                      start(async () => {
                        const r = await removeClosure(c.id);
                        if (r.ok) router.refresh();
                        else toast.error(r.error);
                      })
                    }
                  >
                    Entfernen
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
        {canEdit && (
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const form = e.currentTarget;
              const f = new FormData(form);
              const from = String(f.get("from") ?? "");
              start(async () => {
                const r = await addClosure({ from, to: String(f.get("to") || from), label: String(f.get("label") ?? "") });
                if (r.ok) {
                  form.reset();
                  toast.success("Eingetragen.");
                  router.refresh();
                } else toast.error(r.error);
              });
            }}
          >
            <div>
              <Label htmlFor="closure-from" className="text-xs">
                Erster Tag
              </Label>
              <Input id="closure-from" name="from" type="date" required className="w-40" />
            </div>
            <div>
              <Label htmlFor="closure-to" className="text-xs">
                Letzter Tag
              </Label>
              <Input id="closure-to" name="to" type="date" className="w-40" />
            </div>
            <div className="min-w-0 flex-1 basis-40">
              <Label htmlFor="closure-label" className="text-xs">
                Anlass
              </Label>
              <Input id="closure-label" name="label" placeholder="Betriebsferien" maxLength={60} />
            </div>
            <Button type="submit" size="sm" variant="outline" disabled={pending}>
              Eintragen
            </Button>
          </form>
        )}
      </section>
    </div>
  );
}
