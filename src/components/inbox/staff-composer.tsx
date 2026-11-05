"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { LoaderCircle, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { sendStaffMessage } from "@/server/actions/inbox";

export function StaffComposer({ conversationId, canWrite }: { conversationId: string; canWrite: boolean }) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [pending, start] = useTransition();
  const submit = () =>
    start(async () => {
      const r = await sendStaffMessage({ conversationId, body });
      if (r.ok) {
        setBody("");
        router.refresh();
      } else toast.error(r.error);
    });

  return (
    <form
      className="border-t bg-card p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (body.trim()) submit();
      }}
    >
      <label htmlFor="staff-reply" className="sr-only">
        Antwort als Team
      </label>
      {!canWrite && (
        <p className="mb-2 text-xs text-muted-foreground">Mit dem Senden übernimmst du das Gespräch – die Assistentin antwortet dann nicht mehr.</p>
      )}
      {/* Tastenkürzel nur mit Tastatur sinnvoll – auf Touch-Geräten ausgeblendet (über dem Feld, damit der Knopf an seinem Platz bleibt) */}
      <p id="staff-reply-shortcut" className="mb-1 hidden text-right text-[11px] text-muted-foreground md:pointer-fine:block">
        Senden mit Strg/⌘ + Enter
      </p>
      <div className="flex items-end gap-2">
        <Textarea
          id="staff-reply"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && body.trim()) {
              e.preventDefault();
              submit();
            }
          }}
          placeholder="Antwort als Team schreiben …"
          aria-describedby="staff-reply-shortcut"
          rows={2}
          maxLength={2000}
          className="min-h-10 resize-none"
        />
        <Button type="submit" disabled={pending || !body.trim()} aria-label="Antwort senden">
          {pending ? <LoaderCircle className="animate-spin" aria-hidden /> : <Send aria-hidden />}
          <span className="hidden sm:inline">Senden</span>
        </Button>
      </div>
    </form>
  );
}
