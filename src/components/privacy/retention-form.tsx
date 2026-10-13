"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { applyRetentionNow, setRetention } from "@/server/actions/privacy";

export function RetentionForm({ days, canEdit }: { days: number | null; canEdit: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <div className="space-y-3">
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const raw = String(new FormData(e.currentTarget).get("days") ?? "").trim();
          start(async () => {
            const r = await setRetention(raw === "" ? null : Number(raw));
            if (r.ok) {
              toast.success("Aufbewahrungsfrist gespeichert.");
              router.refresh();
            } else toast.error(r.error);
          });
        }}
      >
        <div className="space-y-1.5">
          <Label htmlFor="retention">Inhalte abgeschlossener Gespräche löschen nach (Tagen)</Label>
          <Input id="retention" name="days" type="number" min={1} max={3650} defaultValue={days ?? ""} placeholder="nicht festgelegt" disabled={!canEdit} className="w-48" />
        </div>
        {canEdit && (
          <Button type="submit" variant="outline" disabled={pending}>
            Speichern
          </Button>
        )}
      </form>
      {canEdit && (
        <Button
          size="sm"
          variant="secondary"
          disabled={pending || days === null}
          onClick={() =>
            start(async () => {
              const r = await applyRetentionNow();
              if (r.ok) toast.success(`${r.data!.messages} Nachrichteninhalte gelöscht.`);
              else toast.error(r.error);
            })
          }
        >
          Frist jetzt anwenden
        </Button>
      )}
    </div>
  );
}
