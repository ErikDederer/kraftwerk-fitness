import type { SchedulingProvider } from "@/server/scheduling/provider";

/**
 * Vertrag einer Branchensoftware-Anbindung (Vorlage – noch von keinem Anbieter umgesetzt).
 *
 * Eine Anbindung liefert einen `SchedulingProvider`, der statt des Tresen-Kalenders verwendet wird, und sagt,
 * ob die Zugangsdaten funktionieren. Umsetzen heißt: diese Datei je Anbieter implementieren, Vertragstests gegen
 * Beispielantworten aus dessen Doku schreiben (tests/fixtures/<anbieter>/) und im Verzeichnis `ready` freischalten.
 * Regeln: Aufrufe über `connectorFetch` (Timeout, Wiederholung, Fehlerarten); Buchen atomar und idempotent;
 * ist die Software nicht erreichbar, übergibt die Assistentin an das Team – nie ein stiller Ersatz.
 */
export interface BranchSoftwareAdapter<Secret extends Record<string, unknown> = Record<string, unknown>> {
  /** Schlüssel aus dem Verzeichnis (catalog.ts) */
  readonly key: string;
  /** Prüft die Zugangsdaten beim Verbinden; liefert den Namen des Kontos für die Anzeige */
  verify(secret: Secret): Promise<{ accountLabel: string }>;
  /** Terminquelle für die Assistentin und die Oberfläche */
  scheduling(secret: Secret, businessId: string): SchedulingProvider;
}

export class BranchSoftwareNotAvailable extends Error {
  constructor(key: string) {
    super(`Die Anbindung „${key}“ ist vorbereitet, aber noch nicht umgesetzt.`);
    this.name = "BranchSoftwareNotAvailable";
  }
}

const ADAPTERS = new Map<string, BranchSoftwareAdapter>();

/** Umsetzungen melden sich hier an – bis dahin gibt es für keinen Anbieter einen Adapter. */
export function registerBranchSoftware(adapter: BranchSoftwareAdapter) {
  ADAPTERS.set(adapter.key, adapter);
}

export function branchSoftwareAdapter(key: string): BranchSoftwareAdapter {
  const adapter = ADAPTERS.get(key);
  if (!adapter) throw new BranchSoftwareNotAvailable(key);
  return adapter;
}
