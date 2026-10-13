"use client";

import { useState, useTransition } from "react";
import { Lock } from "lucide-react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { updateStudioSettings } from "@/server/actions/knowledge";

type Settings = { assistant_enabled: boolean; followup_enabled: boolean; booking_lead_minutes: number };

function Row({ id, label, hint, children }: { id: string; label: string; hint: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-3">
      <div>
        <Label htmlFor={id} className="font-medium">
          {label}
        </Label>
        <p id={`${id}-hint`} className="mt-0.5 text-xs text-muted-foreground">
          {hint}
        </p>
      </div>
      {children}
    </div>
  );
}

export function SettingsForm({ initial, canEdit }: { initial: Settings; canEdit: boolean }) {
  const [s, setS] = useState(initial);
  const [pending, start] = useTransition();
  const save = (next: Settings) => {
    setS(next);
    start(async () => {
      const r = await updateStudioSettings(next);
      if (r.ok) toast.success("Einstellungen gespeichert.");
      else {
        toast.error(r.error);
        setS(s);
      }
    });
  };
  return (
    <div className="divide-y rounded-xl border bg-card px-4">
      <Row id="assistant-enabled" label="Assistentin Mia aktiv" hint="Aus: Neue Nachrichten gehen direkt an das Team (mit kurzer automatischer Eingangsbestätigung).">
        <Switch
          id="assistant-enabled"
          aria-describedby="assistant-enabled-hint"
          checked={s.assistant_enabled}
          disabled={!canEdit || pending}
          onCheckedChange={(v) => save({ ...s, assistant_enabled: v })}
        />
      </Row>
      <Row
        id="followup-enabled"
        label="Eine Erinnerung erlaubt (bei erfüllten Bedingungen)"
        hint="Nur nach ausdrücklicher Einwilligung im Chat, ohne Abmeldung, bei bekanntem Status „Link gesendet“ und solange die KI zuständig ist. Höchstens eine je Kontakt."
      >
        <Switch
          id="followup-enabled"
          aria-describedby="followup-enabled-hint"
          checked={s.followup_enabled}
          disabled={!canEdit || pending}
          onCheckedChange={(v) => save({ ...s, followup_enabled: v })}
        />
      </Row>
      <Row id="marketing" label="Massenversand / Werbung" hint="In Version 1 fest deaktiviert (keine Rundschreiben, Geburtstagsgrüße oder Bewertungsanfragen).">
        <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
          <Lock className="size-3.5" aria-hidden /> aus
          <Switch id="marketing" checked={false} disabled aria-describedby="marketing-hint" />
        </span>
      </Row>
      <Row id="lead" label="Mindestvorlauf für Buchungen (Minuten)" hint="Termine können frühestens so viele Minuten im Voraus gebucht werden.">
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const v = Number(new FormData(e.currentTarget).get("lead"));
            if (Number.isInteger(v) && v >= 0 && v <= 10080) save({ ...s, booking_lead_minutes: v });
            else toast.error("Bitte 0 bis 10080 Minuten angeben.");
          }}
        >
          <Input id="lead" name="lead" type="number" min={0} max={10080} defaultValue={s.booking_lead_minutes} disabled={!canEdit} className="w-24" aria-describedby="lead-hint" />
          {canEdit && (
            <Button size="sm" variant="outline" type="submit" disabled={pending}>
              Speichern
            </Button>
          )}
        </form>
      </Row>
    </div>
  );
}
