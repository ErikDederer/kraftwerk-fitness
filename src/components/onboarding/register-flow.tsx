"use client";

import { useState } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { BranchIcon } from "@/components/branch/branch-icon";
import { BranchPicker, type BranchTile } from "@/components/branch/branch-picker";
import { Button } from "@/components/ui/button";
import { RegisterForm } from "./register-form";

/**
 * Registrierung in zwei Schritten: 1. „Was für ein Betrieb bist du?“ (Kacheln mit Suche),
 * 2. Konto anlegen. Mit ?branche=hotel (z. B. von einer Branchen-Unterseite) startet sie direkt bei Schritt 2.
 */
export function RegisterFlow({ tiles, initialBranch, turnstileSiteKey, nonce }: { tiles: BranchTile[]; initialBranch: string | null; turnstileSiteKey?: string; nonce?: string }) {
  const valid = (c: string | null) => (c && tiles.some((t) => t.code === c) ? c : null);
  const [branch, setBranch] = useState<string | null>(valid(initialBranch));
  const [step, setStep] = useState<1 | 2>(valid(initialBranch) ? 2 : 1);
  const chosen = tiles.find((t) => t.code === branch);

  if (step === 1 || !chosen) {
    return (
      <div className="space-y-5">
        <div>
          <p className="text-xs font-medium text-muted-foreground">Schritt 1 von 2</p>
          <h2 className="text-lg font-semibold">Was für ein Betrieb bist du?</h2>
          <p className="text-sm text-muted-foreground">Danach passen Begriffe, Fragen und Kalender zu deiner Branche.</p>
        </div>
        <BranchPicker tiles={tiles} value={branch} onChange={setBranch} name="branchChoice" />
        <div className="sticky bottom-0 -mx-1 flex justify-end bg-card/95 px-1 py-3 backdrop-blur">
          <Button type="button" className="h-10" disabled={!chosen} onClick={() => setStep(2)}>
            {chosen ? `Weiter als ${chosen.name}` : "Bitte eine Kachel wählen"} <ArrowRight aria-hidden />
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md space-y-5">
      <div>
        <p className="text-xs font-medium text-muted-foreground">Schritt 2 von 2</p>
        <h2 className="text-lg font-semibold">Konto anlegen</h2>
      </div>
      <div className="flex items-center gap-3 rounded-xl border bg-muted/40 p-3" data-testid="chosen-branch">
        <span className="grid size-9 place-items-center rounded-lg bg-primary text-primary-foreground">
          <BranchIcon name={chosen.icon} className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs text-muted-foreground">Deine Branche</p>
          <p className="font-medium">{chosen.name}</p>
        </div>
        <Button type="button" variant="ghost" size="sm" onClick={() => setStep(1)}>
          <ArrowLeft aria-hidden /> Ändern
        </Button>
      </div>
      <RegisterForm branch={chosen.code} turnstileSiteKey={turnstileSiteKey} nonce={nonce} />
    </div>
  );
}
