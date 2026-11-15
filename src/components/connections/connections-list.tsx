import { formatBerlin } from "@/lib/time";
import { cn } from "@/lib/utils";
import { CATEGORY_LABEL, type ConnectorState, type ConnectorView } from "@/server/connectors/registry";

/** Dieselben vier Statusfarben wie überall: grün = läuft, orange = braucht dich, grau = nicht verbunden. */
const DOT: Record<ConnectorState, string> = {
  connected: "bg-status-ai",
  error: "bg-status-team-required",
  not_connected: "border border-status-closed bg-transparent",
  unavailable: "border border-status-closed bg-transparent",
};
const LABEL: Record<ConnectorState, string> = { connected: "Verbunden", error: "Fehler", not_connected: "Nicht verbunden", unavailable: "Bald verfügbar" };
const TEXT: Record<ConnectorState, string> = {
  connected: "text-status-ai",
  error: "text-status-team-required",
  not_connected: "text-muted-foreground",
  unavailable: "text-muted-foreground",
};

/**
 * Health-Status je Anbindung: Name, Zustand, ein Satz, letzte Synchronisierung.
 * `actions` liefert je Anbindung höchstens einen Knopf (Verbinden/Trennen) – von der Seite übergeben.
 */
export function ConnectionsList({ items: all, actions }: { items: ConnectorView[]; actions?: (item: ConnectorView) => React.ReactNode }) {
  // Vorbereitete Branchensoftware (noch ohne Anbindung) steht gesammelt darunter – die Liste bleibt kurz
  const upcoming = all.filter((c) => c.category === "software" && c.state === "unavailable");
  const items = all.filter((c) => !upcoming.includes(c));
  return (
    <>
    <ul className="divide-y" aria-label="Verbindungen">
      {items.map((c) => (
        <li key={c.key} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0" aria-label={`${c.name}: ${LABEL[c.state]}`}>
          <div className="min-w-0 flex-1 basis-64">
            <p className="flex flex-wrap items-center gap-x-2 text-sm font-medium">
              {c.name}
              <span className="text-xs font-normal text-muted-foreground">{CATEGORY_LABEL[c.category]}</span>
            </p>
            <p className="mt-0.5 text-sm text-muted-foreground">{c.detail}</p>
            {(c.accountLabel || c.lastSyncAt) && (
              <p className="mt-0.5 text-xs text-muted-foreground">
                {c.accountLabel}
                {c.accountLabel && c.lastSyncAt && " · "}
                {c.lastSyncAt && `Zuletzt abgeglichen: ${formatBerlin(new Date(c.lastSyncAt), "dd.MM. HH:mm")}`}
              </p>
            )}
          </div>
          <div className="flex items-center gap-3">
            <span className={cn("inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap", TEXT[c.state])}>
              <span className={cn("size-1.5 rounded-full", DOT[c.state])} aria-hidden />
              {LABEL[c.state]}
            </span>
            {actions?.(c)}
          </div>
        </li>
      ))}
    </ul>
    {upcoming.length > 0 && (
      <details className="mt-3 rounded-lg border bg-muted/40 px-3 py-2 text-sm">
        <summary className="cursor-pointer font-medium">Deine Buchungssoftware anbinden – bald verfügbar ({upcoming.length})</summary>
        <p className="mt-2 text-muted-foreground">
          In Vorbereitung: {upcoming.map((c) => c.name).join(", ")}. Bis dahin trägst du unter Assistentin → Verhalten deinen Buchungslink ein – die Assistentin beantwortet
          Fragen und schickt für Buchungen den Link.
        </p>
      </details>
    )}
    </>
  );
}
