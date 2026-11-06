"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { updateBusinessProfile } from "@/server/actions/knowledge";

type Profile = { name: string; assistant_name: string; address_form: "du" | "sie"; crm_provider: "internal" | "magicline" };

/** Studio-spezifische Stimme: Name des Studios, Name der Assistentin, Anrede. */
export function ProfileForm({ initial, canEdit }: { initial: Profile; canEdit: boolean }) {
  const [pending, start] = useTransition();
  return (
    <form
      className="space-y-3 rounded-xl border bg-card p-4"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        start(async () => {
          const r = await updateBusinessProfile({
            name: String(f.get("name") ?? ""),
            assistant_name: String(f.get("assistant_name") ?? ""),
            address_form: f.get("address_form") === "sie" ? "sie" : "du",
            crm_provider: f.get("crm_provider") === "magicline" ? "magicline" : "internal",
          });
          if (r.ok) toast.success("Studio-Profil gespeichert.");
          else toast.error(r.error);
        });
      }}
    >
      <div className="space-y-1">
        <Label htmlFor="business-name">Name des Studios</Label>
        <Input id="business-name" name="name" defaultValue={initial.name} maxLength={120} required disabled={!canEdit} />
      </div>
      <div className="space-y-1">
        <Label htmlFor="assistant-name">Name der Assistentin</Label>
        <Input id="assistant-name" name="assistant_name" defaultValue={initial.assistant_name} maxLength={40} required disabled={!canEdit} />
        <p className="text-xs text-muted-foreground">Die Assistentin stellt sich mit diesem Namen als KI vor.</p>
      </div>
      <fieldset className="space-y-1" disabled={!canEdit}>
        <legend className="text-sm font-medium">Anrede der Kund·innen</legend>
        <div className="flex gap-4 text-sm">
          <label className="flex items-center gap-1.5">
            <input type="radio" name="address_form" value="du" defaultChecked={initial.address_form === "du"} /> du
          </label>
          <label className="flex items-center gap-1.5">
            <input type="radio" name="address_form" value="sie" defaultChecked={initial.address_form === "sie"} /> Sie
          </label>
        </div>
      </fieldset>
      <div className="space-y-1">
        <Label htmlFor="crm-provider">Studiosoftware (CRM)</Label>
        <select
          id="crm-provider"
          name="crm_provider"
          defaultValue={initial.crm_provider}
          disabled={!canEdit}
          className="h-9 w-full rounded-md border bg-card px-2 text-sm"
        >
          <option value="internal">Eigener Kalender (Tresen AI)</option>
          <option value="magicline">Magicline (Vorschau – nur Demo-Daten)</option>
        </select>
      </div>
      {canEdit && (
        <Button size="sm" type="submit" disabled={pending}>
          Profil speichern
        </Button>
      )}
    </form>
  );
}
