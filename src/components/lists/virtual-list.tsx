"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useVirtualizer, useWindowVirtualizer } from "@tanstack/react-virtual";
import { LoaderCircle } from "lucide-react";
import { cn } from "@/lib/utils";

type LoadMore<T> = (cursor: string) => Promise<{ ok: true; items: T[]; nextCursor: string | null } | { ok: false; error: string }>;

type Props<T> = {
  /** Erste Seite (vom Server gerendert) */
  initialItems: T[];
  initialCursor: string | null;
  loadMore: LoadMore<T>;
  getKey: (item: T) => string;
  renderItem: (item: T) => ReactNode;
  /** Geschätzte Zeilenhöhe in px (wird danach gemessen) */
  estimateSize: number;
  ariaLabel: string;
  /** container: eigene Scrollfläche (z. B. Spalte); window: Seite scrollt */
  mode?: "container" | "window";
  className?: string;
  listClassName?: string;
};

/**
 * Lange Listen: rendert nur sichtbare Zeilen (TanStack Virtual) und lädt per Keyset-Cursor nach,
 * sobald das Ende in Sicht kommt. Die Liste bleibt eine echte <ul>/<li>-Liste für Screenreader;
 * aria-setsize/aria-posinset nennen die Position, auch wenn nicht alle Zeilen im DOM sind.
 */
export function VirtualList<T>(props: Props<T>) {
  const { initialItems, initialCursor, loadMore, getKey, estimateSize } = props;
  const [items, setItems] = useState(initialItems);
  const [cursor, setCursor] = useState(initialCursor);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const keyOf = useRef(getKey);
  useEffect(() => {
    keyOf.current = getKey;
  });

  // Neue erste Seite vom Server (z. B. nach router.refresh): neue Einträge oben übernehmen, Rest behalten
  const [serverPage, setServerPage] = useState(initialItems);
  if (serverPage !== initialItems) {
    setServerPage(initialItems);
    const fresh = new Set(initialItems.map(getKey));
    setItems([...initialItems, ...items.filter((p) => !fresh.has(getKey(p)))]);
  }

  const next = useCallback(async () => {
    if (!cursor || busy.current) return;
    busy.current = true;
    setLoading(true);
    const r = await loadMore(cursor);
    busy.current = false;
    setLoading(false);
    if (!r.ok) return setError(r.error);
    setError(null);
    const key = keyOf.current;
    setItems((prev) => {
      const seen = new Set(prev.map(key));
      return [...prev, ...r.items.filter((i) => !seen.has(key(i)))];
    });
    setCursor(r.nextCursor);
  }, [cursor, loadMore]);

  return props.mode === "window" ? (
    <WindowBody {...props} items={items} hasMore={Boolean(cursor)} loading={loading} error={error} onEnd={next} estimateSize={estimateSize} />
  ) : (
    <ContainerBody {...props} items={items} hasMore={Boolean(cursor)} loading={loading} error={error} onEnd={next} estimateSize={estimateSize} />
  );
}

type BodyProps<T> = Props<T> & { items: T[]; hasMore: boolean; loading: boolean; error: string | null; onEnd: () => void };

function ContainerBody<T>({ items, hasMore, loading, error, onEnd, getKey, renderItem, estimateSize, ariaLabel, className, listClassName }: BodyProps<T>) {
  const parent = useRef<HTMLDivElement>(null);
  const v = useVirtualizer({
    count: items.length,
    getScrollElement: () => parent.current,
    estimateSize: () => estimateSize,
    overscan: 8,
    getItemKey: (i) => getKey(items[i]),
    initialRect: { width: 320, height: 900 },
  });
  const virtual = v.getVirtualItems();
  const lastIndex = virtual.at(-1)?.index ?? -1;
  useEffect(() => {
    if (hasMore && lastIndex >= items.length - 10) onEnd();
  }, [hasMore, lastIndex, items.length, onEnd]);

  return (
    <div ref={parent} className={cn("min-h-0 flex-1 overflow-y-auto", className)}>
      <ul aria-label={ariaLabel} className={cn("relative w-full", listClassName)} style={{ height: v.getTotalSize() }}>
        {virtual.map((row) => (
          <li
            key={row.key}
            data-index={row.index}
            ref={v.measureElement}
            aria-setsize={hasMore ? -1 : items.length}
            aria-posinset={row.index + 1}
            className="absolute top-0 left-0 w-full"
            style={{ transform: `translateY(${row.start}px)` }}
          >
            {renderItem(items[row.index])}
          </li>
        ))}
      </ul>
      <Footer loading={loading} error={error} onRetry={onEnd} />
    </div>
  );
}

function WindowBody<T>({ items, hasMore, loading, error, onEnd, getKey, renderItem, estimateSize, ariaLabel, className, listClassName }: BodyProps<T>) {
  const list = useRef<HTMLUListElement>(null);
  const [offset, setOffset] = useState(0);
  useEffect(() => {
    const update = () => setOffset((list.current?.getBoundingClientRect().top ?? 0) + window.scrollY);
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  const v = useWindowVirtualizer({
    count: items.length,
    estimateSize: () => estimateSize,
    overscan: 8,
    scrollMargin: offset,
    getItemKey: (i) => getKey(items[i]),
    initialRect: { width: 800, height: 900 },
  });
  const virtual = v.getVirtualItems();
  const lastIndex = virtual.at(-1)?.index ?? -1;
  useEffect(() => {
    if (hasMore && lastIndex >= items.length - 10) onEnd();
  }, [hasMore, lastIndex, items.length, onEnd]);

  return (
    <div className={className}>
      <ul ref={list} aria-label={ariaLabel} className={cn("relative w-full", listClassName)} style={{ height: v.getTotalSize() }}>
        {virtual.map((row) => (
          <li
            key={row.key}
            data-index={row.index}
            ref={v.measureElement}
            aria-setsize={hasMore ? -1 : items.length}
            aria-posinset={row.index + 1}
            className="absolute top-0 left-0 w-full"
            style={{ transform: `translateY(${row.start - v.options.scrollMargin}px)` }}
          >
            {renderItem(items[row.index])}
          </li>
        ))}
      </ul>
      <Footer loading={loading} error={error} onRetry={onEnd} />
    </div>
  );
}

function Footer({ loading, error, onRetry }: { loading: boolean; error: string | null; onRetry: () => void }) {
  if (loading)
    return (
      <p className="flex items-center justify-center gap-2 py-3 text-xs text-muted-foreground" role="status">
        <LoaderCircle className="size-3.5 animate-spin" aria-hidden /> Lädt weitere …
      </p>
    );
  if (error)
    return (
      <p className="py-3 text-center text-xs text-destructive" role="alert">
        {error}{" "}
        <button type="button" className="underline" onClick={onRetry}>
          Erneut versuchen
        </button>
      </p>
    );
  return null;
}
