"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { updateCostComparison } from "@/server/actions/knowledge";

export function CostComparisonForm({ value }: { value: number | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const raw = String(new FormData(e.currentTarget).get("amount") ?? "").trim().replace(",", ".");
        const amount = raw === "" ? null : Number(raw);
        if (amount !== null && !Number.isFinite(amount)) return void toast.error("Bitte einen Betrag in Euro angeben.");
        start(async () => {
          const r = await updateCostComparison({ monthlyEur: amount });
          if (r.ok) {
            toast.success(amount === null ? "Vergleich entfernt." : "Vergleichswert gespeichert.");
            router.refresh();
          } else toast.error(r.error);
        });
      }}
    >
      <div className="space-y-1">
        <Label htmlFor="cc-amount" className="text-xs">
          Bisherige Kosten im Monat (€)
        </Label>
        <Input id="cc-amount" name="amount" inputMode="decimal" placeholder="z. B. 520" defaultValue={value ?? ""} className="w-36" aria-describedby="cc-hint" />
      </div>
      <Button size="sm" variant="outline" type="submit" disabled={pending}>
        Speichern
      </Button>
      <p id="cc-hint" className="basis-full text-xs text-muted-foreground">
        Zum Beispiel Aushilfe am Empfang, Telefonservice oder andere Software. Leer lassen entfernt den Vergleich.
      </p>
    </form>
  );
}
