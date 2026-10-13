"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { simulateMembershipCompletion } from "@/server/actions/membership";

export function CompleteButton({ token }: { token: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();
  return (
    <div className="space-y-2">
      <Button
        className="h-11 w-full"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await simulateMembershipCompletion(token);
            if (r.ok) router.refresh();
            else setError(r.error);
          })
        }
      >
        {pending && <LoaderCircle className="animate-spin" aria-hidden />}
        Abschluss simulieren
      </Button>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
