"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Bot, CircleCheck, Hand, LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { ConversationStatus } from "@/domain/labels";
import { closeConversation, returnConversationToAi, takeOverConversation, type ActionResult } from "@/server/actions/inbox";

export function ThreadActions({ conversationId, status, assignedToMe }: { conversationId: string; status: ConversationStatus; assignedToMe: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = (fn: (id: string) => Promise<ActionResult>, success: string) =>
    start(async () => {
      const r = await fn(conversationId);
      if (r.ok) {
        toast.success(success);
        router.refresh();
      } else toast.error(r.error);
    });

  return (
    <div className="flex flex-wrap items-center gap-2">
      {pending && <LoaderCircle className="size-4 animate-spin text-muted-foreground" aria-label="Wird ausgeführt" />}
      {(status !== "team_active" || !assignedToMe) && status !== "closed" && (
        <Button size="sm" onClick={() => run(takeOverConversation, "Gespräch übernommen – Assistenz pausiert.")} disabled={pending}>
          <Hand aria-hidden /> Übernehmen
        </Button>
      )}
      {status !== "ai_active" && (
        <Button size="sm" variant="outline" onClick={() => run(returnConversationToAi, "An die Assistenz zurückgegeben.")} disabled={pending}>
          <Bot aria-hidden /> An Assistenz zurückgeben
        </Button>
      )}
      {status !== "closed" && (
        <Button size="sm" variant="ghost" onClick={() => run(closeConversation, "Gespräch abgeschlossen.")} disabled={pending}>
          <CircleCheck aria-hidden /> Abschließen
        </Button>
      )}
    </div>
  );
}
