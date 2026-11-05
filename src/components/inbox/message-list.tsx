import { Bot, HeartPulse, Info, Megaphone, UserRound } from "lucide-react";
import { formatBerlin } from "@/lib/time";
import { cn } from "@/lib/utils";
import type { ThreadMessage } from "@/server/queries/inbox";
import { MessageText } from "./message-text";
import { ScrollAnchor } from "./scroll-anchor";

export function MessageList({ messages, allowedOrigin }: { messages: ThreadMessage[]; allowedOrigin: string }) {
  if (messages.length === 0) {
    return <p className="py-10 text-center text-sm text-muted-foreground">Noch keine Nachrichten. Öffne den Simulator, um als Kund·in zu schreiben.</p>;
  }
  return (
    <ol className="space-y-3" aria-label="Nachrichtenverlauf">
      {messages.map((m) => {
        const time = formatBerlin(new Date(m.createdAt), "dd.MM. HH:mm");
        if (m.role === "system") {
          return (
            <li key={m.id} className="flex justify-center">
              <span className="inline-flex max-w-[90%] items-center gap-1.5 rounded-full bg-muted px-3 py-1 text-xs text-muted-foreground">
                <Info className="size-3 shrink-0" aria-hidden />
                <span>
                  {m.body}
                  {/* Zeit sichtbar und ohne Komma – Systemhinweise haben keinen Autor */}
                  <time dateTime={m.createdAt} className="ml-1.5 whitespace-nowrap opacity-70">
                    · {time}
                  </time>
                </span>
              </span>
            </li>
          );
        }
        const isCustomer = m.role === "customer";
        const label = m.campaign ? "Kampagne" : m.role === "assistant" ? "Assistentin · KI" : m.role === "staff" ? (m.authorName ?? "Team") : "Kund·in";
        return (
          <li key={m.id} className={cn("flex", isCustomer ? "justify-start" : "justify-end")}>
            <div
              className={cn(
                "max-w-[85%] rounded-2xl border px-3.5 py-2 text-sm shadow-xs sm:max-w-[75%]",
                isCustomer && "rounded-bl-sm bg-card",
                m.role === "assistant" && !m.campaign && "rounded-br-sm border-primary/15 bg-accent",
                m.campaign && "rounded-br-sm bg-muted",
                m.role === "staff" && "rounded-br-sm border-status-team-active/20 bg-status-team-active-bg",
              )}
            >
              <div className="mb-0.5 flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                {m.campaign ? <Megaphone className="size-3" aria-hidden /> : m.role === "assistant" && <Bot className="size-3" aria-hidden />}
                {m.role === "staff" && <UserRound className="size-3" aria-hidden />}
                <span>{label}</span>
                <span aria-hidden>·</span>
                <time dateTime={m.createdAt}>{time}</time>
              </div>
              <MessageText text={m.body} allowedOrigin={allowedOrigin} />
              {m.possibleHealthData && (
                <p className="mt-1.5 flex items-center gap-1 text-[11px] text-status-team-required">
                  <HeartPulse className="size-3" aria-hidden />
                  Mögliche Gesundheitsangabe – nicht an die KI weitergegeben
                </p>
              )}
            </div>
          </li>
        );
      })}
      <ScrollAnchor count={messages.length} />
    </ol>
  );
}
