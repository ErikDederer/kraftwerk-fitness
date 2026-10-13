import { FlaskConical } from "lucide-react";

export const DEMO_NOTICE = "Demo · Keine echten Nachrichten, Verträge oder Zahlungen";

export function DemoBanner() {
  return (
    <div
      role="status"
      className="sticky top-0 z-40 flex h-7 items-center justify-center gap-2 bg-amber-100 px-4 py-1.5 text-center text-xs font-medium text-amber-950 border-b border-amber-200"
    >
      <FlaskConical className="size-3.5 shrink-0" aria-hidden />
      <span>{DEMO_NOTICE}</span>
    </div>
  );
}
