export const DEMO_NOTICE = "Demo · Keine echten Nachrichten, Verträge oder Zahlungen";

/** Schmaler Hinweis: eine Zeile, auch auf dem Telefon. */
export function DemoBanner() {
  return (
    <div role="status" className="sticky top-0 z-40 flex h-6 items-center justify-center border-b border-amber-200 bg-amber-50 px-3 text-[11px] font-medium text-amber-950">
      <span className="truncate sm:hidden">Demo – nichts wird wirklich verschickt</span>
      <span className="hidden truncate sm:inline">{DEMO_NOTICE}</span>
    </div>
  );
}

/** Hinweis in der Testumgebung (Staging) – damit niemand sie mit dem echten Betrieb verwechselt. */
export function StagingBanner() {
  return (
    <div role="status" className="sticky top-0 z-40 flex h-6 items-center justify-center border-b border-sky-200 bg-sky-50 px-3 text-[11px] font-medium text-sky-950">
      <span className="truncate">Testumgebung – Zahlungen und Vorlagen laufen im Testmodus</span>
    </div>
  );
}
