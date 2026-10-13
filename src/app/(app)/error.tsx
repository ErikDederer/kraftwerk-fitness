"use client";

import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function AppError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div role="alert" className="mx-auto mt-10 max-w-md rounded-xl border bg-card p-6 text-center shadow-sm">
      <TriangleAlert className="mx-auto size-6 text-destructive" aria-hidden />
      <h1 className="mt-2 text-lg font-semibold">Etwas ist schiefgelaufen</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Die Ansicht konnte nicht geladen werden. Bitte versuche es erneut.
      </p>
      <Button className="mt-4" onClick={reset}>
        Erneut versuchen
      </Button>
    </div>
  );
}
