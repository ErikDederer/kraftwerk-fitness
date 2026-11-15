"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { saveDepositSettings } from "@/server/actions/connections";

type Service = { id: string; name: string; euros: string };
const HOLD = [
  [30, "30 Minuten"],
  [60, "1 Stunde"],
  [120, "2 Stunden"],
  [240, "4 Stunden"],
  [1440, "1 Tag"],
] as const;

/** Anzahlung je Leistung und Frist – erst sichtbar, wenn das Stripe-Konto bereit ist. */
export function DepositSettings({ services, holdMinutes, canEdit }: { services: Service[]; holdMinutes: number; canEdit: boolean }) {
  const router = useRouter();
  const [rows, setRows] = useState(services);
  const [hold, setHold] = useState(holdMinutes);
  const [pending, start] = useTransition();
  return (
    <form
      className="mt-4 space-y-3 border-t pt-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await saveDepositSettings({ holdMinutes: hold as 30, services: rows.map((s) => ({ id: s.id, euros: s.euros })) });
          if (r.ok) {
            toast.success("Anzahlungen gespeichert.");
            router.refresh();
          } else toast.error(r.error);
        });
      }}
    >
      <div>
        <p className="font-medium">Anzahlung je Leistung</p>
        <p className="text-xs text-muted-foreground">Leer = keine Anzahlung. Der Termin ist reserviert, bis die Anzahlung eingeht – sonst gibt die Assistentin ihn wieder frei.</p>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {rows.map((s, i) => (
          <div key={s.id} className="flex items-center gap-2">
            <Label htmlFor={`deposit-${s.id}`} className="min-w-0 flex-1 truncate text-sm">
              {s.name}
            </Label>
            <Input
              id={`deposit-${s.id}`}
              inputMode="decimal"
              placeholder="keine"
              value={s.euros}
              onChange={(e) => setRows(rows.map((r, j) => (j === i ? { ...r, euros: e.currentTarget.value } : r)))}
              disabled={!canEdit}
              className="w-24 text-right"
              aria-label={`Anzahlung für ${s.name} in Euro`}
            />
            <span className="text-sm text-muted-foreground">€</span>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Label htmlFor="deposit-hold" className="text-sm">
          Zeit zum Bezahlen
        </Label>
        <select id="deposit-hold" value={hold} onChange={(e) => setHold(Number(e.currentTarget.value))} disabled={!canEdit} className="h-8 rounded-md border bg-card px-2 text-sm">
          {HOLD.map(([v, label]) => (
            <option key={v} value={v}>
              {label}
            </option>
          ))}
        </select>
        {canEdit && (
          <Button type="submit" size="sm" disabled={pending} className="ml-auto">
            Speichern
          </Button>
        )}
      </div>
    </form>
  );
}
