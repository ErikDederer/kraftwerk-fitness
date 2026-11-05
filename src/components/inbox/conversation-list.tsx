import Link from "next/link";
import { Search } from "lucide-react";
import { StatusBadge } from "@/components/status-badge";
import { Input } from "@/components/ui/input";
import { SOURCE_LABELS, STATUS_LABELS, type ConversationStatus, type ContactSource } from "@/domain/labels";
import { formatBerlin } from "@/lib/time";
import { cn } from "@/lib/utils";
import type { ConversationListItem } from "@/server/queries/inbox";

const FILTERS: (ConversationStatus | "all")[] = ["all", "team_required", "ai_active", "team_active", "awaiting_reply", "closed"];

function href(params: { c?: string; q?: string; status?: string }) {
  const sp = new URLSearchParams();
  if (params.q) sp.set("q", params.q);
  if (params.status && params.status !== "all") sp.set("status", params.status);
  if (params.c) sp.set("c", params.c);
  const s = sp.toString();
  return `/gespraeche${s ? `?${s}` : ""}`;
}

export function ConversationList({
  items,
  selectedId,
  q,
  status,
}: {
  items: ConversationListItem[];
  selectedId?: string;
  q?: string;
  status?: ConversationStatus;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <form action="/gespraeche" role="search" className="space-y-2 border-b p-3">
        <label htmlFor="inbox-search" className="sr-only">
          Gespräche durchsuchen
        </label>
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input id="inbox-search" name="q" defaultValue={q} placeholder="Name suchen …" className="pl-8" />
        </div>
        {status && <input type="hidden" name="status" value={status} />}
        <nav aria-label="Nach Status filtern" className="flex flex-wrap gap-1">
          {FILTERS.map((f) => {
            const active = (status ?? "all") === f;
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
        </nav>
      </form>
      {items.length === 0 ? (
        <p className="p-6 text-center text-sm text-muted-foreground">Keine Gespräche gefunden.</p>
      ) : (
        <ul className="min-h-0 flex-1 overflow-y-auto" aria-label="Gespräche">
          {items.map((c) => {
            const active = c.id === selectedId;
            return (
              <li key={c.id}>
                <Link
                  href={href({ c: c.id, q, status })}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "block border-b px-3 py-2.5 transition-colors hover:bg-muted/60",
                    active && "bg-accent/70 hover:bg-accent",
                  )}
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
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
