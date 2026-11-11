"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { removeWaitlistEntry } from "@/server/actions/calendar";

export function RemoveWaitlistButton({ entryId, name }: { entryId: string; name: string }) {
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={pending}
      aria-label={`${name} von der Warteliste entfernen`}
      onClick={() =>
        start(async () => {
          const r = await removeWaitlistEntry(entryId);
          if (r.ok) toast.success("Von der Warteliste entfernt.");
          else toast.error(r.error);
        })
      }
    >
      Entfernen
    </Button>
  );
}
