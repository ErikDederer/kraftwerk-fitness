"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { updateSavingsAssumptions } from "@/server/actions/knowledge";

export function SavingsForm({ minutes, rate }: { minutes: number; rate: number }) {
  const [pending, start] = useTransition();
  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        start(async () => {
          const r = await updateSavingsAssumptions({ minutes: Number(f.get("minutes")), rate: Number(f.get("rate")) });
          if (r.ok) toast.success("Annahmen gespeichert.");
          else toast.error(r.error);
        });
      }}
    >
      <div className="space-y-1">
        <Label htmlFor="sv-minutes" className="text-xs">Minuten je Antwort</Label>
        <Input id="sv-minutes" name="minutes" type="number" step="0.5" min={0} max={60} defaultValue={minutes} className="w-24" />
      </div>
      <div className="space-y-1">
        <Label htmlFor="sv-rate" className="text-xs">Stundensatz Team (€)</Label>
        <Input id="sv-rate" name="rate" type="number" step="0.5" min={0} max={200} defaultValue={rate} className="w-28" />
      </div>
      <Button size="sm" variant="outline" type="submit" disabled={pending}>
        Annahmen speichern
      </Button>
    </form>
  );
}
