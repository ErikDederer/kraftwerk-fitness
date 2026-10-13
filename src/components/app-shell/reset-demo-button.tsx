"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { resetDemo } from "@/server/actions/demo";

export function ResetDemoButton() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      variant="ghost"
      size="sm"
      className="w-full justify-start text-muted-foreground"
      disabled={pending}
      onClick={() => {
        if (!window.confirm("Alle Demo-Daten auf den Ausgangszustand zurücksetzen?")) return;
        start(async () => {
          const r = await resetDemo();
          if (r.ok) {
            toast.success("Demo zurückgesetzt.");
            router.push("/");
            router.refresh();
          } else toast.error(r.error);
        });
      }}
    >
      <RotateCcw aria-hidden /> Demo zurücksetzen
    </Button>
  );
}
