"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";

/**
 * Live-Updates über Server-Sent Events (/api/live) – genau ein Stream je Seite.
 * Der Browser spricht nur mit unserem Server (CSP connect-src 'self'); der Server abonniert Supabase Realtime.
 * Ereignisse:
 *  - „message“: neue Nachricht im geöffneten Gespräch (Verlauf lädt per Cursor nach)
 *  - „conversation“: das geöffnete Gespräch hat sich geändert (Status, Zuweisung) → router.refresh()
 *  - „list“: irgendein Gespräch des Betriebs hat sich geändert (Liste lädt die erste Seite nach)
 * Fällt der Stream aus, werden „message“ und „list“ ersatzweise alle 15 Sekunden ausgelöst.
 * Bewusst kein router.refresh() für Listenänderungen: das würde laufende Navigationen überholen.
 */
type LiveEvent = "message" | "conversation" | "list";
type Bus = { on: (event: LiveEvent, fn: () => void) => () => void };

const LiveContext = createContext<Bus | null>(null);

export function LiveProvider({ conversationId, children }: { conversationId?: string; children: ReactNode }) {
  const router = useRouter();
  const listeners = useRef(new Map<LiveEvent, Set<() => void>>());
  const [bus] = useState<Bus>(() => ({
    on(event, fn) {
      const set = listeners.current.get(event) ?? new Set();
      set.add(fn);
      listeners.current.set(event, set);
      return () => set.delete(fn);
    },
  }));

  useEffect(() => {
    // Ereignisse bündeln: viele Änderungen in kurzer Zeit → ein Abruf je Art
    const timers = new Map<LiveEvent, ReturnType<typeof setTimeout>>();
    const emit = (event: LiveEvent) => {
      if (timers.has(event)) return;
      timers.set(
        event,
        setTimeout(() => {
          timers.delete(event);
          listeners.current.get(event)?.forEach((fn) => fn());
        }, event === "message" ? 150 : 1000),
      );
    };
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    let fallback: ReturnType<typeof setInterval> | undefined;
    const refresh = () => {
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => document.visibilityState === "visible" && router.refresh(), 800);
    };
    const startFallback = () => {
      fallback ??= setInterval(() => {
        if (document.visibilityState !== "visible") return;
        emit("message");
        emit("list");
      }, 15_000);
    };
    if (typeof EventSource === "undefined") {
      startFallback();
      return () => clearInterval(fallback);
    }
    const es = new EventSource(`/api/live${conversationId ? `?c=${conversationId}` : ""}`);
    es.addEventListener("message", () => emit("message"));
    es.addEventListener("list", () => emit("list"));
    es.addEventListener("conversation", refresh);
    es.addEventListener("open", () => {
      clearInterval(fallback);
      fallback = undefined;
    });
    es.addEventListener("error", startFallback);
    return () => {
      es.close();
      timers.forEach(clearTimeout);
      clearTimeout(refreshTimer);
      clearInterval(fallback);
    };
  }, [conversationId, router]);

  return <LiveContext.Provider value={bus}>{children}</LiveContext.Provider>;
}

/** Reagiert auf ein Live-Ereignis (ohne Provider: nichts). */
export function useLiveEvent(event: LiveEvent, handler: () => void) {
  const bus = useContext(LiveContext);
  const ref = useRef(handler);
  useEffect(() => {
    ref.current = handler;
  });
  useEffect(() => bus?.on(event, () => ref.current()), [bus, event]);
}
