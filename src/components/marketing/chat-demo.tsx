import { cn } from "@/lib/utils";

/**
 * Beispiel-Chat der Branche. Die Nachrichten erscheinen nacheinander (reines CSS, kein JavaScript);
 * bei „Bewegung reduzieren“ stehen sie sofort da. Für Screenreader ist es eine gewöhnliche Liste.
 */
export function ChatDemo({ messages, assistantName = "Tresa" }: { messages: { from: "customer" | "assistant"; text: string }[]; assistantName?: string }) {
  return (
    <figure className="mx-auto w-full max-w-sm rounded-3xl border bg-card p-3 shadow-sm">
      <figcaption className="flex items-center gap-2 border-b px-2 pb-2.5 text-sm">
        <span className="grid size-8 place-items-center rounded-full bg-primary text-xs font-semibold text-primary-foreground" aria-hidden>
          {assistantName.slice(0, 1)}
        </span>
        <span className="leading-tight">
          <span className="block font-medium">{assistantName}</span>
          <span className="block text-xs text-muted-foreground">Digitale Assistenz (KI) · antwortet sofort</span>
        </span>
      </figcaption>
      <ol className="space-y-2 px-1 pt-3 pb-1" aria-label="Beispielgespräch">
        {messages.map((m, i) => (
          <li
            key={i}
            className={cn("chat-demo-in flex motion-reduce:animate-none", m.from === "customer" ? "justify-end" : "justify-start")}
            style={{ animationDelay: `${0.4 + i * 1.1}s` }}
          >
            <span
              className={cn(
                "max-w-[85%] rounded-2xl px-3 py-2 text-sm leading-snug",
                m.from === "customer" ? "rounded-br-md bg-primary text-primary-foreground" : "rounded-bl-md bg-muted text-foreground",
              )}
            >
              <span className="sr-only">{m.from === "customer" ? "Kund·in: " : `${assistantName}: `}</span>
              {m.text}
            </span>
          </li>
        ))}
      </ol>
    </figure>
  );
}
