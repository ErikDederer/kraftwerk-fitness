"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { disconnectCalendar } from "@/server/actions/connections";

/** Genau ein Knopf je Anbindung: „Verbinden“, „Neu verbinden“ (bei Fehler) oder „Trennen“. */
export function ConnectionActions({ provider, name, state }: { provider: string; name: string; state: "connected" | "error" | "not_connected" }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const disconnect = () =>
    start(async () => {
      const r = await disconnectCalendar(provider);
      if (r.ok) {
        toast.success(`${name} getrennt. Die Zugangsdaten sind gelöscht.`);
        router.refresh();
      } else toast.error(r.error);
    });
  if (state === "not_connected") {
    return (
      <Button size="sm" asChild>
        {/* bewusst ein normaler Link: Der Server leitet zur Zustimmungsseite des Anbieters weiter */}
        <a href={`/api/connect/${provider}/start`}>Verbinden</a>
      </Button>
    );
  }
  return (
    <span className="flex items-center gap-2">
      {state === "error" && (
        <Button size="sm" asChild>
          <a href={`/api/connect/${provider}/start`}>Neu verbinden</a>
        </Button>
      )}
      <Button size="sm" variant="outline" disabled={pending} onClick={disconnect} aria-label={`${name} trennen`}>
        Trennen
      </Button>
    </span>
  );
}
