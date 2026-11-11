import { MessagesSquare } from "lucide-react";

export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <span className="grid size-8 place-items-center rounded-lg bg-primary text-primary-foreground shadow-sm">
        <MessagesSquare className="size-4.5" aria-hidden />
      </span>
      <span className="leading-tight">
        <span className="block text-sm font-semibold tracking-tight">Tresen AI</span>
        <span className={compact ? "hidden text-xs text-muted-foreground sm:block" : "block text-xs text-muted-foreground"}>Die KI-Rezeption für deinen Betrieb</span>
      </span>
    </div>
  );
}
