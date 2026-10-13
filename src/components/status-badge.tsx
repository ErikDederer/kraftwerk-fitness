import { Bot, CircleCheck, Hand, UserRound } from "lucide-react";
import { cn } from "@/lib/utils";
import { STATUS_LABELS, STATUS_STYLES, type ConversationStatus } from "@/domain/labels";

const ICONS = { ai_active: Bot, team_required: Hand, team_active: UserRound, closed: CircleCheck };

export function StatusBadge({ status, className }: { status: ConversationStatus; className?: string }) {
  const Icon = ICONS[status];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap",
        STATUS_STYLES[status],
        className,
      )}
    >
      <Icon className="size-3" aria-hidden />
      {STATUS_LABELS[status]}
    </span>
  );
}

export function Pill({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap", className)}>
      {children}
    </span>
  );
}
