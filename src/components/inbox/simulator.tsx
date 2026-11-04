"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { LoaderCircle, Send, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { simulateCustomerMessage } from "@/server/actions/inbox";
import type { ThreadMessage } from "@/server/queries/inbox";
import { MessageText } from "./message-text";
import { ScrollAnchor } from "./scroll-anchor";

export const QUICK_REPLIES = [
  "Hallo, ich möchte ein Probetraining buchen.",
  "Morgen Nachmittag",
  "1",
  "Ja",
  "Was kostet eine Mitgliedschaft?",
  "Ja, schick mir den Link.",
  "Wann habt ihr geöffnet?",
  "Ich möchte mit einem Mitarbeiter sprechen.",
  "Bitte keine weiteren Nachrichten.",
  "Habt ihr eine Sauna mit Meerblick?",
];

const OUTCOME_HINTS: Partial<Record<string, string>> = {
  silent: "Das Team ist zuständig – die Assistenz antwortet nicht.",
  duplicate: "Doppelte Zustellung erkannt – ignoriert.",
  opt_out_recorded: "Abmeldung bereits gespeichert – keine erneute Bestätigung.",
  discarded: "Antwort verworfen, weil sich der Gesprächsstatus geändert hat.",
};

export function Simulator({
  conversationId,
  contactName,
  messages,
  allowedOrigin,
  studioName,
  assistantName,
}: {
  studioName: string;
  assistantName: string;
  conversationId: string;
  contactName: string;
  messages: ThreadMessage[];
  allowedOrigin: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [pending, start] = useTransition();
  const visible = messages.filter((m) => m.role !== "system");

  const send = (value: string) => {
    const body = value.trim();
    if (!body || pending) return;
    start(async () => {
      const r = await simulateCustomerMessage({ conversationId, text: body });
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      setText("");
      const hint = r.data && OUTCOME_HINTS[r.data.outcome];
      if (hint) toast.info(hint);
      router.refresh();
    });
  };

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button size="sm" variant="outline">
          <Smartphone aria-hidden /> Simulator öffnen
        </Button>
      </SheetTrigger>
      <SheetContent side="right" className="flex flex-col gap-0 p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-md">
        <SheetHeader className="border-b bg-[#075e54] text-white">
          <SheetTitle className="text-white">{contactName}</SheetTitle>
          <SheetDescription className="text-white/80">
            WhatsApp-Simulator – du schreibst als Kund·in. Keine echten Nachrichten.
          </SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto bg-[#efeae2] p-3" aria-live="polite">
          <ol className="space-y-2">
            {visible.map((m) => {
              const mine = m.role === "customer";
              return (
                <li key={m.id} className={cn("flex", mine ? "justify-end" : "justify-start")}>
                  <div className={cn("max-w-[85%] rounded-lg px-3 py-1.5 text-sm shadow-xs", mine ? "bg-[#d9fdd3]" : "bg-white")}>
                    {!mine && (
                      <span className="block text-[11px] font-semibold text-[#075e54]">
                        {m.role === "assistant" ? `${studioName} · ${assistantName} (KI)` : `${studioName} · Team`}
                      </span>
                    )}
                    <MessageText text={m.body} allowedOrigin={allowedOrigin} />
                  </div>
                </li>
              );
            })}
            {pending && (
              <li className="flex justify-start">
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs text-muted-foreground">
                  <LoaderCircle className="size-3 animate-spin" aria-hidden /> wird verarbeitet …
                </span>
              </li>
            )}
            <ScrollAnchor count={visible.length + (pending ? 1 : 0)} />
          </ol>
        </div>
        <div className="border-t bg-card p-3">
          <p className="mb-1.5 text-xs font-medium text-muted-foreground" id="quick-replies-label">
            Schnellantworten
          </p>
          <div className="mb-3 flex max-h-24 flex-wrap gap-1.5 overflow-y-auto" role="group" aria-labelledby="quick-replies-label">
            {QUICK_REPLIES.map((q) => (
              <button
                key={q}
                type="button"
                disabled={pending}
                onClick={() => send(q)}
                className="rounded-full border bg-background px-2.5 py-1 text-xs hover:bg-muted disabled:opacity-50"
              >
                {q}
              </button>
            ))}
          </div>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              send(text);
            }}
          >
            <label htmlFor="sim-input" className="sr-only">
              Nachricht als Kund·in
            </label>
            <Input id="sim-input" value={text} onChange={(e) => setText(e.target.value)} placeholder="Nachricht schreiben …" maxLength={1000} disabled={pending} />
            <Button type="submit" disabled={pending || !text.trim()} aria-label="Als Kund·in senden">
              <Send aria-hidden />
            </Button>
          </form>
        </div>
      </SheetContent>
    </Sheet>
  );
}
