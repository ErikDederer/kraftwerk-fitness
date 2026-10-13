"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { revokePermission } from "@/server/actions/privacy";

export function RevokeButton({ contactId, kind, label }: { contactId: string; kind: "followup" | "marketing"; label: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      size="xs"
      variant="ghost"
      className="mt-1 h-auto px-0 text-xs text-muted-foreground underline-offset-2 hover:underline"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await revokePermission({ contactId, kind });
          if (r.ok) {
            toast.success("Widerspruch gespeichert.");
            router.refresh();
          } else toast.error(r.error);
        })
      }
    >
      {label}
    </Button>
  );
}
