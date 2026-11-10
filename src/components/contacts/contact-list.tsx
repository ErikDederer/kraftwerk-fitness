"use client";

import { useCallback } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { useVocabulary } from "@/components/branch/branch-provider";
import { VirtualList } from "@/components/lists/virtual-list";
import { MEMBERSHIP_LABELS, SOURCE_LABELS, lifecycleLabel, type ContactSource } from "@/domain/labels";
import { cn } from "@/lib/utils";
import { fetchContactsPage } from "@/server/actions/lists";
import type { ContactRow } from "@/server/queries/contacts";

/** Kontaktliste: virtualisiert (10.000+ Kontakte), lädt per Keyset-Cursor nach. */
export function ContactList({
  rows,
  nextCursor,
  q,
  filter,
  days,
  selectedId,
}: {
  rows: ContactRow[];
  nextCursor: string | null;
  q?: string;
  filter: string;
  days?: number;
  selectedId?: string;
}) {
  const v = useVocabulary();
  const loadMore = useCallback((cursor: string) => fetchContactsPage({ q, filter, days, cursor }), [q, filter, days]);
  const getKey = useCallback((r: ContactRow) => r.id, []);
  const href = (k: string) => {
    const p = new URLSearchParams();
    if (q) p.set("q", q);
    if (filter !== "all") p.set("status", filter);
    if (days) p.set("tage", String(days));
    p.set("k", k);
    return `/kontakte?${p}`;
  };

  return (
    <VirtualList
      key={`${q ?? ""}|${filter}|${days ?? ""}`}
      mode="window"
      initialItems={rows}
      initialCursor={nextCursor}
      loadMore={loadMore}
      getKey={getKey}
      estimateSize={62}
      ariaLabel="Kontakte"
      listClassName="rounded-xl border bg-card"
      renderItem={(r) => (
        <Link
          href={href(r.id)}
          aria-current={selectedId === r.id ? "true" : undefined}
          className={cn("flex items-center gap-3 border-b px-4 py-3 hover:bg-muted/50", selectedId === r.id && "bg-accent/60")}
        >
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">{r.name}</span>
            <span className="block truncate text-xs text-muted-foreground">
              {r.anonymized ? "anonymisiert" : lifecycleLabel(r.lifecycle, v)}
              {r.membership && r.membership !== "not_sent" && ` · ${MEMBERSHIP_LABELS[r.membership]}`}
              {` · ${SOURCE_LABELS[r.source as ContactSource] ?? r.source}`}
            </span>
          </span>
          <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        </Link>
      )}
    />
  );
}
