"use client";

import { useBranch } from "@/components/branch/branch-provider";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { LoaderCircle, Send, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { CHANNEL_LABELS, isChannel, type Channel } from "@/domain/labels";
import { cn } from "@/lib/utils";
import { simulateCustomerMessage } from "@/server/actions/inbox";
import type { ThreadMessage } from "@/server/queries/inbox";
import { MessageText } from "./message-text";
import { ScrollAnchor } from "./scroll-anchor";

/** Allgemeine Schnellantworten; davor stehen die Beispielnachrichten des Branchenpakets. */
const QUICK_REPLIES = [
  "Morgen Nachmittag",
  "1",
  "Ja",
  "Wann habt ihr geöffnet?",
  "Ich möchte mit einem Mitarbeiter sprechen.",
  "Bitte keine weiteren Nachrichten.",
  "Habt ihr eine Sauna mit Meerblick?",
];

/** Farben je Kanal, damit der Testchat wie der echte Kanal wirkt. */
const THEMES: Record<Channel, { header: string; canvas: string; mine: string; name: string }> = {
  whatsapp: { header: "bg-[#075e54]", canvas: "bg-[#efeae2]", mine: "bg-[#d9fdd3]", name: "text-[#075e54]" },
  instagram: { header: "bg-gradient-to-r from-[#833ab4] via-[#c13584] to-[#e1306c]", canvas: "bg-neutral-50", mine: "bg-[#efe3fb]", name: "text-[#8a3ab9]" },
  facebook: { header: "bg-[#0866ff]", canvas: "bg-neutral-50", mine: "bg-[#dbe8ff]", name: "text-[#0866ff]" },
  web: { header: "bg-primary", canvas: "bg-muted/40", mine: "bg-accent", name: "text-primary" },
  email: { header: "bg-neutral-700", canvas: "bg-muted/40", mine: "bg-accent", name: "text-foreground" },
  other: { header: "bg-neutral-700", canvas: "bg-muted/40", mine: "bg-accent", name: "text-foreground" },
};

const OUTCOME_HINTS: Partial<Record<string, string>> = {
  silent: "Das Team ist zuständig – die Assistentin antwortet nicht.",
  duplicate: "Doppelte Zustellung erkannt – ignoriert.",
  opt_out_recorded: "Abmeldung bereits gespeichert – keine erneute Bestätigung.",
  discarded: "Antwort verworfen, weil sich der Gesprächsstatus geändert hat.",
};

export function Simulator({
  conversationId,
  contactName,
  channel,
  messages,
  allowedOrigin,
  businessName,
  assistantName,
}: {
  businessName: string;
  assistantName: string;
  conversationId: string;
  contactName: string;
  channel: string;
  messages: ThreadMessage[];
  allowedOrigin: string;
}) {
  const router = useRouter();
  const branch = useBranch();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [pending, start] = useTransition();
  const visible = messages.filter((m) => m.role !== "system");
  const theme = THEMES[isChannel(channel) ? channel : "other"];
  const channelLabel = CHANNEL_LABELS[isChannel(channel) ? channel : "other"];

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
          <Smartphone aria-hidden /> Testchat
        </Button>
      </SheetTrigger>
      <SheetContent side="right" className="flex flex-col gap-0 p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-md">
        <SheetHeader className={cn("border-b text-white", theme.header)}>
          <SheetTitle className="text-white">{contactName}</SheetTitle>
          <SheetDescription className="text-white/80">
            Testchat · {channelLabel} – du schreibst als Kund·in. Es werden keine echten Nachrichten verschickt.
          </SheetDescription>
        </SheetHeader>
        <div className={cn("min-h-0 flex-1 overflow-y-auto p-3", theme.canvas)} aria-live="polite">
          <ol className="space-y-2">
            {visible.map((m) => {
              const mine = m.role === "customer";
              return (
                <li key={m.id} className={cn("flex", mine ? "justify-end" : "justify-start")}>
                  <div className={cn("max-w-[85%] rounded-lg px-3 py-1.5 text-sm shadow-xs", mine ? theme.mine : "bg-white")}>
                    {!mine && (
                      <span className={cn("block text-[11px] font-semibold", theme.name)}>
                        {m.role === "assistant" ? `${businessName} · ${assistantName} (KI)` : `${businessName} · Team`}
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
            {[...new Set([...branch.suggestions, ...QUICK_REPLIES, ...(branch.membershipFlow ? ["Ja, schick mir den Link."] : [])])].map((q) => (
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
