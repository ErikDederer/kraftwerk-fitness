"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { Label } from "@/components/ui/label";
import { updateModelProvider } from "@/server/actions/knowledge";

const NAMES: Record<string, string> = { anthropic: "Claude (Anthropic)", openai: "OpenAI" };

/** Auswahl des Sprachmodells – erscheint nur, wenn mehr als ein Anbieter freigeschaltet ist. */
export function ModelProviderForm({ available, current, defaultProvider }: { available: string[]; current: string | null; defaultProvider: string }) {
  const [pending, start] = useTransition();
  return (
    <div className="space-y-1">
      <Label htmlFor="model-provider" className="text-xs text-foreground">
        Sprachmodell für deinen Betrieb
      </Label>
      <select
        id="model-provider"
        defaultValue={current ?? ""}
        disabled={pending}
        className="h-8 rounded-md border bg-card px-2 text-xs"
        onChange={(e) => {
          const value = e.currentTarget.value || null;
          start(async () => {
            const r = await updateModelProvider(value);
            if (r.ok) toast.success("Sprachmodell gespeichert. Es gilt ab der nächsten Nachricht.");
            else toast.error(r.error);
          });
        }}
      >
        <option value="">Standard ({NAMES[defaultProvider] ?? defaultProvider})</option>
        {available.map((p) => (
          <option key={p} value={p}>
            {NAMES[p] ?? p}
          </option>
        ))}
      </select>
    </div>
  );
}
