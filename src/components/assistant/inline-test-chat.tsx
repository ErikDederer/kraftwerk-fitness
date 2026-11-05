"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { LoaderCircle, RotateCcw, Send } from "lucide-react";
import { toast } from "sonner";
import { MessageText } from "@/components/inbox/message-text";
import { ScrollAnchor } from "@/components/inbox/scroll-anchor";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { createSimulatedConversation, simulateCustomerMessage } from "@/server/actions/inbox";
import type { ThreadMessage } from "@/server/queries/inbox";

const SUGGESTIONS = ["Wann habt ihr geöffnet?", "Was kostet ein Abo?", "Ich möchte ein Probetraining buchen.", "Was muss ich mitbringen?"];

/**
 * Testchat neben dem Fragebogen: du schreibst wie eine Kundin, die Assistentin antwortet mit deinen Angaben.
 * Das Gespräch wird beim ersten Senden als fiktiver Testkontakt angelegt (`?test=<id>`); nichts verlässt das System.
 */
export function InlineTestChat({
  conversationId,
  messages,
  allowedOrigin,
  assistantName,
  basePath,
}: {
  conversationId: string | null;
  messages: ThreadMessage[];
  allowedOrigin: string;
  assistantName: string;
  basePath: string;
}) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [pending, start] = useTransition();
  // basePath darf eigene Parameter haben (z. B. „/onboarding?schritt=testchat“)
  const href = (id?: string) => {
    const [path, qs = ""] = basePath.split("?");
    const params = new URLSearchParams(qs);
    if (id) params.set("test", id);
    else params.delete("test");
    const q = params.toString();
    return q ? `${path}?${q}` : path;
  };
  const visible = messages.filter((m) => m.role === "customer" || m.role === "assistant" || m.role === "staff");

  const send = (value: string) => {
    const body = value.trim();
    if (!body || pending) return;
    start(async () => {
      let id = conversationId;
      if (!id) {
        const created = await createSimulatedConversation("website");
        if (!created.ok || !created.data) return void toast.error(created.ok ? "Testchat konnte nicht starten." : created.error);
        id = created.data.conversationId;
      }
      const r = await simulateCustomerMessage({ conversationId: id, text: body });
      if (!r.ok) return void toast.error(r.error);
      setText("");
      if (id !== conversationId) router.replace(href(id), { scroll: false });
      else router.refresh();
    });
  };

  return (
    <section aria-label="Testchat" className="flex h-[32rem] flex-col overflow-hidden rounded-xl border bg-card">
      <header className="flex items-center justify-between gap-2 border-b px-4 py-3">
        <div className="min-w-0">
          <h2 className="font-semibold">Testchat</h2>
          <p className="text-xs text-muted-foreground">Schreib wie eine Kundin. Nichts wird verschickt, Testbuchungen blockieren keine echten Termine.</p>
        </div>
        {conversationId && (
          <Button size="sm" variant="ghost" onClick={() => router.replace(href(), { scroll: false })} disabled={pending}>
            <RotateCcw aria-hidden /> Neu
          </Button>
        )}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto bg-muted/30 p-3" aria-live="polite">
        {visible.length === 0 && !pending ? (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">Probier zum Beispiel:</p>
            <div className="flex flex-wrap gap-1.5">
              {SUGGESTIONS.map((q) => (
                <button key={q} type="button" onClick={() => send(q)} className="rounded-full border bg-card px-2.5 py-1 text-xs hover:bg-muted">
                  {q}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <ol className="space-y-2">
            {visible.map((m) => {
              const mine = m.role === "customer";
              return (
                <li key={m.id} className={cn("flex", mine ? "justify-end" : "justify-start")}>
                  <div className={cn("max-w-[85%] rounded-lg px-3 py-1.5 text-sm", mine ? "bg-accent" : "border bg-card")}>
                    {!mine && <span className="block text-[11px] font-semibold text-primary">{m.role === "assistant" ? assistantName : "Team"}</span>}
                    <MessageText text={m.body} allowedOrigin={allowedOrigin} />
                  </div>
                </li>
              );
            })}
            {pending && (
              <li className="flex justify-start">
                <span className="inline-flex items-center gap-1.5 rounded-lg border bg-card px-3 py-1.5 text-xs text-muted-foreground">
                  <LoaderCircle className="size-3 animate-spin" aria-hidden /> {assistantName} schreibt …
                </span>
              </li>
            )}
            <ScrollAnchor count={visible.length + (pending ? 1 : 0)} />
          </ol>
        )}
      </div>
      <form
        className="flex gap-2 border-t p-3"
        onSubmit={(e) => {
          e.preventDefault();
          send(text);
        }}
      >
        <label htmlFor="testchat-input" className="sr-only">
          Nachricht an die Assistentin
        </label>
        <Input id="testchat-input" value={text} onChange={(e) => setText(e.target.value)} placeholder="Frag etwas …" maxLength={1000} disabled={pending} />
        <Button type="submit" disabled={pending || !text.trim()} aria-label="Senden">
          <Send aria-hidden />
        </Button>
      </form>
    </section>
  );
}
