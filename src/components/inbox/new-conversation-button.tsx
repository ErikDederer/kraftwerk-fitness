"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { SOURCE_LABELS, type ContactSource } from "@/domain/labels";
import { createSimulatedConversation } from "@/server/actions/inbox";

/** Quellen für fiktive Testkontakte (Kanal-Quellen entstehen nur über echte Kanäle) */
const TEST_SOURCES: ContactSource[] = ["website", "instagram_form", "import", "whatsapp_link"];

export function NewConversationButton() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" disabled={pending}>
          <Plus aria-hidden /> Testkontakt
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>Fiktiven Kontakt anlegen – Quelle:</DropdownMenuLabel>
        {TEST_SOURCES.map((s) => (
          <DropdownMenuItem
            key={s}
            onSelect={() =>
              start(async () => {
                const r = await createSimulatedConversation(s);
                if (r.ok && r.data) router.push(`/gespraeche?test=1&c=${r.data.conversationId}`);
                else if (!r.ok) toast.error(r.error);
              })
            }
          >
            {SOURCE_LABELS[s]}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
