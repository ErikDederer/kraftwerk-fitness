"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { fetchOlderMessages } from "@/server/actions/lists";
import type { ThreadMessage } from "@/server/queries/inbox";
import { useLiveEvent } from "./live-updates";
import { MessageItem } from "./message-list";

/**
 * Verlauf eines Gesprächs: zuerst die letzten 50 Nachrichten (Server), ältere beim Hochscrollen
 * (Keyset-Cursor), neue live über /api/live. Beim Nachladen oben bleibt die Scrollposition erhalten;
 * neue Nachrichten scrollen nur mit, wenn man ohnehin unten war.
 */
export function ChatThread({
  conversationId,
  initialMessages,
  olderCursor: initialOlder,
  allowedOrigin,
}: {
  conversationId: string;
  initialMessages: ThreadMessage[];
  olderCursor: string | null;
  allowedOrigin: string;
}) {
  const [messages, setMessages] = useState(initialMessages);
  const [olderCursor, setOlderCursor] = useState(initialOlder);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const top = useRef<HTMLDivElement>(null);
  const busy = useRef(false);
  // Vor dem Voranstellen gemerkte Höhe → danach Scrollposition korrigieren
  const anchor = useRef<{ height: number; top: number } | null>(null);
  const stickToBottom = useRef(true);
  const latest = useRef(initialMessages.at(-1)?.cursor ?? null);

  const merge = useCallback((incoming: ThreadMessage[], where: "start" | "end") => {
    setMessages((prev) => {
      const seen = new Set(prev.map((m) => m.id));
      const add = incoming.filter((m) => !seen.has(m.id));
      if (add.length === 0) return prev;
      return where === "start" ? [...add, ...prev] : [...prev, ...add];
    });
  }, []);

  // Neue erste Seite vom Server (router.refresh, z. B. nach eigener Antwort): neue Nachrichten anhängen
  const [serverPage, setServerPage] = useState(initialMessages);
  if (serverPage !== initialMessages) {
    setServerPage(initialMessages);
    const seen = new Set(messages.map((m) => m.id));
    const add = initialMessages.filter((m) => !seen.has(m.id));
    if (add.length) setMessages([...messages, ...add]);
  }
  useEffect(() => {
    const last = serverPage.at(-1)?.cursor;
    if (last && (!latest.current || last > latest.current)) latest.current = last;
  }, [serverPage]);

  const loadOlder = useCallback(async () => {
    if (!olderCursor || busy.current) return;
    busy.current = true;
    setLoadingOlder(true);
    const el = scroller.current;
    if (el) anchor.current = { height: el.scrollHeight, top: el.scrollTop };
    const r = await fetchOlderMessages(conversationId, olderCursor);
    busy.current = false;
    setLoadingOlder(false);
    if (!r.ok) return;
    merge(r.items, "start");
    setOlderCursor(r.nextCursor);
  }, [conversationId, olderCursor, merge]);

  const loadNewer = useCallback(async () => {
    if (!latest.current) return;
    const res = await fetch(`/api/live/data?kind=messages&c=${conversationId}&after=${encodeURIComponent(latest.current)}`, { cache: "no-store" });
    if (!res.ok) return;
    const { items } = (await res.json()) as { items: ThreadMessage[] };
    if (items.length === 0) return;
    latest.current = items.at(-1)!.cursor;
    merge(items, "end");
  }, [conversationId, merge]);

  useLiveEvent("message", loadNewer);

  // Scrollposition: nach dem Voranstellen halten, sonst (wenn man unten war) unten bleiben
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (anchor.current) {
      el.scrollTop = anchor.current.top + (el.scrollHeight - anchor.current.height);
      anchor.current = null;
    } else if (stickToBottom.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages]);

  // Oben angekommen → ältere laden
  useEffect(() => {
    const el = top.current;
    const root = scroller.current;
    if (!el || !root || !olderCursor) return;
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && loadOlder(), { root, rootMargin: "200px 0px 0px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [olderCursor, loadOlder]);

  return (
    <div
      ref={scroller}
      onScroll={(e) => {
        const el = e.currentTarget;
        stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
      }}
      className="min-h-0 flex-1 overflow-y-auto bg-background px-4 py-4"
      data-testid="chat-scroller"
    >
      {messages.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">Noch keine Nachrichten. Öffne den Testchat, um als Kund·in zu schreiben.</p>
      ) : (
        <>
          <div ref={top} aria-hidden className="h-px" />
          {olderCursor ? (
            <p className="flex items-center justify-center gap-2 pb-3 text-xs text-muted-foreground" role="status">
              {loadingOlder ? (
                <>
                  <LoaderCircle className="size-3.5 animate-spin" aria-hidden /> Ältere Nachrichten werden geladen …
                </>
              ) : (
                <button type="button" className="underline" onClick={loadOlder}>
                  Ältere Nachrichten laden
                </button>
              )}
            </p>
          ) : (
            <p className="pb-3 text-center text-xs text-muted-foreground">Beginn des Gesprächs</p>
          )}
          <ol className="space-y-3" aria-label="Nachrichtenverlauf">
            {messages.map((m) => (
              <MessageItem key={m.id} m={m} allowedOrigin={allowedOrigin} />
            ))}
          </ol>
        </>
      )}
    </div>
  );
}
