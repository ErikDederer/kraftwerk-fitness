"use client";

import { useActionState, useState, useTransition } from "react";
import { BranchIcon } from "@/components/branch/branch-icon";
import { BranchPicker, type BranchTile } from "@/components/branch/branch-picker";
import { LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createBusiness, openBillingPortal, startCheckout, type BusinessState } from "@/server/actions/onboarding";

type Plan = { code: string; name: string; description: string; price: string; budget: string };

export function BusinessStep({ plans, tiles, initialBranch }: { plans: Plan[]; tiles: BranchTile[]; initialBranch: string | null }) {
  const [state, action, pending] = useActionState<BusinessState, FormData>(createBusiness, {});
  const known = initialBranch && tiles.some((t) => t.code === initialBranch) ? initialBranch : null;
  const [branch, setBranch] = useState<string | null>(known);
  const [picking, setPicking] = useState(!known);
  const chosen = tiles.find((t) => t.code === branch);
  return (
    <form action={action} className="space-y-4">
      {chosen && !picking ? (
        <div className="flex items-center gap-3 rounded-xl border bg-muted/40 p-3" data-testid="chosen-branch">
          <input type="hidden" name="branchCode" value={chosen.code} />
          <span className="grid size-9 place-items-center rounded-lg bg-primary text-primary-foreground">
            <BranchIcon name={chosen.icon} className="size-4" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-xs text-muted-foreground">Deine Branche</p>
            <p className="font-medium">{chosen.name}</p>
          </div>
          <Button type="button" variant="ghost" size="sm" onClick={() => setPicking(true)}>
            Ändern
          </Button>
        </div>
      ) : (
        <div className="space-y-2">
          <p className="text-sm font-medium">Was für ein Betrieb bist du?</p>
          <BranchPicker
            tiles={tiles}
            value={branch}
            onChange={(c) => {
              setBranch(c);
              setPicking(false);
            }}
          />
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="businessName">Name des Betriebs</Label>
          <Input id="businessName" name="businessName" required maxLength={120} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="displayName">Dein Name</Label>
          <Input id="displayName" name="displayName" required maxLength={80} />
        </div>
      </div>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Tarif (14 Tage testen, danach monatlich kündbar)</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {plans.map((p, i) => (
            <label key={p.code} className="flex cursor-pointer gap-3 rounded-xl border p-4 has-checked:border-primary has-checked:bg-primary/5">
              <input type="radio" name="planCode" value={p.code} defaultChecked={i === plans.length - 1} className="mt-1" />
              <span>
                <span className="block font-semibold">
                  {p.name} · {p.price}/Monat
                </span>
                <span className="block text-xs text-muted-foreground">{p.description}</span>
                <span className="block text-xs text-muted-foreground">Inklusive Nutzungsbudget bis {p.budget}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      {state.error && (
        <Alert variant="destructive" aria-live="assertive">
          <AlertDescription>{state.error}</AlertDescription>
        </Alert>
      )}
      <Button type="submit" disabled={pending}>
        {pending && <LoaderCircle className="animate-spin" aria-hidden />}
        Betrieb anlegen
      </Button>
    </form>
  );
}

export function BillingStep({ status, hasStripe, hasCustomer }: { status: string | null; hasStripe: boolean; hasCustomer: boolean }) {
  const [pending, start] = useTransition();
  const go = (fn: typeof startCheckout) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) return void toast.error(r.error);
      if (r.data?.url) window.location.assign(r.data.url);
    });
  if (!hasStripe) {
    return <p className="text-sm text-muted-foreground">Die Online-Zahlung wird gerade eingerichtet. Dein Testzeitraum läuft weiter – wir melden uns vor Ablauf.</p>;
  }
  return (
    <div className="flex flex-wrap gap-2">
      {status !== "active" && (
        <Button disabled={pending} onClick={() => go(startCheckout)}>
          Abo abschließen
        </Button>
      )}
      {hasCustomer && (
        <Button variant="outline" disabled={pending} onClick={() => go(openBillingPortal)}>
          Rechnungen & Zahlungsart verwalten
        </Button>
      )}
    </div>
  );
}
