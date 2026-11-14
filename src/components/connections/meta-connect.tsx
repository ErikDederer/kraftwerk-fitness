"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { connectMeta, disconnectMeta } from "@/server/actions/connections";

/** Meta verbinden: drei Angaben aus dem Meta Business Manager; geprüft wird sofort. */
export function MetaConnect({ state }: { state: "connected" | "error" | "not_connected" }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();

  if (state !== "not_connected" && !open) {
    return (
      <span className="flex items-center gap-2">
        {state === "error" && (
          <Button size="sm" onClick={() => setOpen(true)}>
            Neu verbinden
          </Button>
        )}
        <Button
          size="sm"
          variant="outline"
          disabled={pending}
          aria-label="Meta trennen"
          onClick={() =>
            start(async () => {
              const r = await disconnectMeta();
              if (r.ok) {
                toast.success("Meta getrennt. Die Zugangsdaten sind gelöscht.");
                router.refresh();
              } else toast.error(r.error);
            })
          }
        >
          Trennen
        </Button>
      </span>
    );
  }
  if (!open) {
    return (
      <Button size="sm" onClick={() => setOpen(true)}>
        Verbinden
      </Button>
    );
  }
  return (
    <form
      className="mt-2 w-full space-y-2 rounded-lg border bg-muted/40 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        start(async () => {
          const r = await connectMeta({ wabaId: String(f.get("wabaId") ?? ""), pageId: String(f.get("pageId") ?? ""), accessToken: String(f.get("accessToken") ?? "") });
          if (r.ok) {
            toast.success("Meta verbunden. Der Status deiner Vorlagen wird jetzt automatisch übernommen.");
            setOpen(false);
            router.refresh();
          } else toast.error(r.error);
        });
      }}
    >
      <p className="text-xs text-muted-foreground">Du findest alle drei Angaben im Meta Business Manager. Das Token speichern wir verschlüsselt.</p>
      <div className="grid gap-2 sm:grid-cols-2">
        <div>
          <Label htmlFor="meta-waba" className="text-xs">
            WhatsApp-Kontonummer (WABA-ID)
          </Label>
          <Input id="meta-waba" name="wabaId" inputMode="numeric" required autoComplete="off" />
        </div>
        <div>
          <Label htmlFor="meta-page" className="text-xs">
            Seiten-ID für Lead-Anzeigen (optional)
          </Label>
          <Input id="meta-page" name="pageId" inputMode="numeric" autoComplete="off" />
        </div>
      </div>
      <div>
        <Label htmlFor="meta-token" className="text-xs">
          Zugriffstoken (Systemnutzer)
        </Label>
        <Input id="meta-token" name="accessToken" type="password" required autoComplete="off" />
      </div>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending}>
          Prüfen und verbinden
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => setOpen(false)}>
          Abbrechen
        </Button>
      </div>
    </form>
  );
}
