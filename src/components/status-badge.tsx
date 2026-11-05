import { cn } from "@/lib/utils";
import { STATUS_LABELS, type ConversationStatus } from "@/domain/labels";

/**
 * Ein Farbschema für Status – genau vier Farben, sonst neutral:
 * grün = Assistentin kümmert sich, orange = wartet auf dich, blau = beim Team, grau = abgeschlossen.
 * „Wartet auf Antwort“ (Kampagne gesendet) ist bewusst neutral: grauer Ring statt eigener Farbe.
 */
const DOT: Record<ConversationStatus, string> = {
  ai_active: "bg-status-ai",
  awaiting_reply: "border border-status-closed bg-transparent",
  team_required: "bg-status-team-required",
  team_active: "bg-status-team-active",
  closed: "bg-status-closed",
};
const TEXT: Record<ConversationStatus, string> = {
  ai_active: "text-status-ai",
  awaiting_reply: "text-muted-foreground",
  team_required: "text-status-team-required",
  team_active: "text-status-team-active",
  closed: "text-muted-foreground",
};

export function StatusBadge({ status, className }: { status: ConversationStatus; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap", TEXT[status], className)}>
      <span className={cn("size-1.5 rounded-full", DOT[status])} aria-hidden />
      {STATUS_LABELS[status]}
    </span>
  );
}

export function Pill({ className, children }: { className?: string; children: React.ReactNode }) {
  return <span className={cn("inline-flex items-center gap-1 text-xs text-muted-foreground whitespace-nowrap", className)}>{children}</span>;
}
