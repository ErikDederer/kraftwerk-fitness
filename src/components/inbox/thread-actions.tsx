"use client";

import { useRouter } from "next/navigation";
import { useTransition, type ReactNode } from "react";
import { Bot, CircleCheck, ExternalLink, Hand, LoaderCircle, MoreHorizontal } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { ConversationStatus } from "@/domain/labels";
import { closeConversation, returnConversationToAi, takeOverConversation, type ActionResult } from "@/server/actions/inbox";

type Action = { key: string; label: string; icon: ReactNode; run: () => void };

/**
 * Aktionen im Gesprächskopf: genau eine Hauptaktion als Button, alles Weitere im ⋯-Menü.
 * Abgeschlossene Gespräche haben keine Hauptaktion (und kein „An Assistenz zurückgeben“).
 */
export function ThreadActions({
  conversationId,
  status,
  assignedToMe,
  inboxUrl,
}: {
  conversationId: string;
  status: ConversationStatus;
  assignedToMe: boolean;
  inboxUrl?: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = (fn: (id: string) => Promise<ActionResult>, success: string) => () =>
    start(async () => {
      const r = await fn(conversationId);
      if (r.ok) {
        toast.success(success);
        router.refresh();
      } else toast.error(r.error);
    });

  const takeOver: Action = { key: "take", label: "Übernehmen", icon: <Hand aria-hidden />, run: run(takeOverConversation, "Gespräch übernommen – die Assistentin pausiert.") };
  const giveBack: Action = { key: "back", label: "An Assistentin zurückgeben", icon: <Bot aria-hidden />, run: run(returnConversationToAi, "An die Assistentin zurückgegeben.") };
  const close: Action = { key: "close", label: "Abschließen", icon: <CircleCheck aria-hidden />, run: run(closeConversation, "Gespräch abgeschlossen.") };

  const mine = status === "team_active" && assignedToMe;
  const primary: Action | undefined = status === "closed" ? undefined : mine ? close : takeOver;
  const more: Action[] = [];
  if (status !== "closed") {
    if (status !== "ai_active" && status !== "awaiting_reply") more.push(giveBack);
    if (primary !== close) more.push(close);
  }

  return (
    <div className="flex shrink-0 items-center gap-1.5">
      {pending && <LoaderCircle className="size-4 animate-spin text-muted-foreground" aria-label="Wird ausgeführt" />}
      {primary && (
        <Button size="sm" onClick={primary.run} disabled={pending}>
          {primary.icon} {primary.label}
        </Button>
      )}
      {(more.length > 0 || inboxUrl) && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="icon-sm" variant="ghost" aria-label="Weitere Aktionen" disabled={pending}>
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-56">
            {more.map((a) => (
              <DropdownMenuItem key={a.key} onSelect={a.run}>
                {a.icon} {a.label}
              </DropdownMenuItem>
            ))}
            {inboxUrl && (
              <>
                {more.length > 0 && <DropdownMenuSeparator />}
                <DropdownMenuItem asChild>
                  <a href={inboxUrl} target="_blank" rel="noopener noreferrer">
                    <ExternalLink aria-hidden /> In Team-Inbox öffnen
                  </a>
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}
