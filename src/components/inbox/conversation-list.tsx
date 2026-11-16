"use client";

import { useCallback, useState } from "react";
import { useLiveEvent } from "./live-updates";
import Link from "next/link";
import { VirtualList } from "@/components/lists/virtual-list";
import { SearchInput } from "@/components/lists/search-input";
import { StatusBadge } from "@/components/status-badge";
import { SOURCE_LABELS, STATUS_LABELS, type ConversationStatus, type ContactSource } from "@/domain/labels";
import { formatBerlin } from "@/lib/time";
import { cn } from "@/lib/utils";
import { fetchConversationsPage } from "@/server/actions/lists";
import type { ConversationListItem } from "@/server/queries/inbox";

const FILTERS: (ConversationStatus | "all")[] = ["all", "team_required", "ai_active", "team_active", "awaiting_reply", "closed"];

function href(params: { c?: string; q?: string; status?: string; test?: boolean }) {
  const sp = new URLSearchParams();
  if (params.q) sp.set("q", params.q);
  if (params.status && params.status !== "all") sp.set("status", params.status);
  if (params.test) sp.set("test", "1");
  if (params.c) sp.set("c", params.c);
  const s = sp.toString();
  return `/gespraeche${s ? `?${s}` : ""}`;
}

export function ConversationList({
  items,
  nextCursor,
  selectedId,
  q,
  status,
  test = false,
}: {
  items: ConversationListItem[];
  nextCursor: string | null;
  selectedId?: string;
  q?: string;
  status?: ConversationStatus;
  /** nur Testgespräche (Testchat/Simulator); sonst sind sie ausgeblendet */
  test?: boolean;
}) {
  const loadMore = useCallback((cursor: string) => fetchConversationsPage({ q, status, cursor, test }), [q, status, test]);
  const getKey = useCallback((c: ConversationListItem) => c.id, []);
  // Live: erste Seite neu laden und oben einmischen (geänderte Gespräche wandern nach oben)
  const [firstPage, setFirstPage] = useState(items);
  const [serverItems, setServerItems] = useState(items);
  if (serverItems !== items) {
    setServerItems(items);
    setFirstPage(items);
  }
  useLiveEvent("list", async () => {
    const p = new URLSearchParams({ kind: "conversations" });
    if (q) p.set("q", q);
    if (status) p.set("status", status);
    if (test) p.set("test", "1");
    const res = await fetch(`/api/live/data?${p}`, { cache: "no-store" });
    if (res.ok) setFirstPage(((await res.json()) as { items: ConversationListItem[] }).items);
  });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <form action="/gespraeche" role="search" className="space-y-2 border-b p-3">
        <SearchInput id="inbox-search" label="Gespräche durchsuchen" placeholder="Name suchen …" reset={["c"]} />
        {status && <input type="hidden" name="status" value={status} />}
        {test && <input type="hidden" name="test" value="1" />}
        <nav aria-label="Nach Status filtern" className="flex flex-wrap gap-1">
          {FILTERS.map((f) => {
            const active = !test && (status ?? "all") === f;
            return (
              <Link
                key={f}
                href={href({ q, status: f })}
                aria-current={active ? "true" : undefined}
                className={cn(
                  "rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors",
                  active ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted",
                )}
              >
                {f === "all" ? "Alle" : STATUS_LABELS[f]}
              </Link>
            );
          })}
          <Link
            href={href({ q, test: !test, status })}
            aria-current={test ? "true" : undefined}
            title="Gespräche aus Testchat und Simulator – standardmäßig ausgeblendet"
            className={cn(
              "rounded-full border border-dashed px-2.5 py-0.5 text-xs font-medium transition-colors",
              test ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted",
            )}
          >
            Test
          </Link>
        </nav>
      </form>
      {items.length === 0 ? (
        <p className="p-6 text-center text-sm text-muted-foreground">Keine Gespräche gefunden.</p>
      ) : (
        <VirtualList
          // neue Suche/Filter → neue Liste (Cursor gilt nur für dieselbe Abfrage)
          key={`${q ?? ""}|${status ?? ""}|${test ? "test" : ""}`}
          initialItems={firstPage}
          initialCursor={nextCursor}
          loadMore={loadMore}
          getKey={getKey}
          estimateSize={86}
          ariaLabel="Gespräche"
          renderItem={(c) => {
            const active = c.id === selectedId;
            return (
              <Link
                href={href({ c: c.id, q, status, test })}
                aria-current={active ? "page" : undefined}
                className={cn("block border-b px-3 py-2.5 transition-colors hover:bg-muted/60", active && "bg-accent/70 hover:bg-accent")}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-semibold">{c.contactName}</span>
                  <time dateTime={c.lastMessageAt} className="shrink-0 text-[11px] text-muted-foreground">
                    {formatBerlin(new Date(c.lastMessageAt), "dd.MM. HH:mm")}
                  </time>
                </div>
                <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">
                  {c.previewRole === "campaign" ? "Kampagne: " : c.previewRole === "assistant" ? "KI: " : c.previewRole === "staff" ? "Team: " : ""}
                  {c.preview || "—"}
                </p>
                <div className="mt-1.5 flex items-center gap-1.5">
                  <StatusBadge status={c.status} />
                  <span className="truncate text-[11px] text-muted-foreground">{SOURCE_LABELS[c.source as ContactSource]}</span>
                </div>
              </Link>
            );
          }}
        />
      )}
    </div>
  );
}
