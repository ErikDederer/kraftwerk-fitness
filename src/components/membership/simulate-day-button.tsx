"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { FastForward, LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { simulate24Hours } from "@/server/actions/membership";

export function SimulateDayButton() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      variant="outline"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await simulate24Hours();
          if (!r.ok) return void toast.error(r.error);
          const d = r.data!;
          const parts = [
            `${d.sent} gesendet`,
            d.cancelled ? `${d.cancelled} storniert` : null,
            d.skipped ? `${d.skipped} zur Prüfung ans Team` : null,
            d.paused ? `${d.paused} pausiert` : null,
          ].filter(Boolean);
          toast.success(`Erinnerungen verarbeitet: ${parts.join(", ")}.`);
          router.refresh();
        })
      }
    >
      {pending ? <LoaderCircle className="animate-spin" aria-hidden /> : <FastForward aria-hidden />}
      24 Stunden simulieren
    </Button>
  );
}
