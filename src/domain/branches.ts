/**
 * Branchenpakete: Alles, was sich zwischen Branchen unterscheidet, sind Daten (Tabelle branch_packages).
 * Der Code kennt nur drei Buchungsmodelle und ein Wörterbuch – keine Branchenbegriffe.
 * Diese Datei ist frei von zod und darf in Client-Komponenten verwendet werden.
 */
import type { BranchPackage, BranchQuestion, Vocabulary } from "./branch-schema";

export type { BranchPackage, BranchQuestion, Landing, Vocabulary } from "./branch-schema";

export const BOOKING_MODELS = ["slot", "stay", "lead"] as const;
export type BookingModel = (typeof BOOKING_MODELS)[number];
/** Arten buchbarer Ressourcen. Slot: staff/table/room/bay, Stay: room/vehicle/boat/unit. */
export const RESOURCE_KINDS = ["staff", "table", "room", "bay", "vehicle", "boat", "unit"] as const;
export type ResourceKind = (typeof RESOURCE_KINDS)[number];
export const KPI_KEYS = ["conversations", "ai_resolved", "bookings", "leads", "response_time", "handoffs", "nights"] as const;
export type KpiKey = (typeof KPI_KEYS)[number];

/** Neutrales Wörterbuch, falls ein Paket fehlt oder unvollständig ist. */
export const DEFAULT_VOCABULARY: Vocabulary = {
  business: "Betrieb",
  business_your: "dein Betrieb",
  business_your_acc: "deinen Betrieb",
  business_your_dat: "deinem Betrieb",
  business_our_dat: "unserem Betrieb",
  resource: "Mitarbeiter·in",
  resource_plural: "Mitarbeitende",
  booking: "Termin",
  booking_plural: "Termine",
  booking_verb: "buchen",
  customer: "Kund·in",
  customer_plural: "Kund·innen",
  intro_service: "Termin",
};

/** Fragen, die für jede Branche gelten (Paketfragen ergänzen bzw. überschreiben sie per key). */
export const COMMON_QUESTIONS: BranchQuestion[] = [
  { key: "opening_hours", title: "Öffnungszeiten", question: "Wann hast du geöffnet?", example: "Mo–Fr 9–18 Uhr, Sa 10–14 Uhr." },
  { key: "address", title: "Adresse & Anfahrt", question: "Wo finden dich deine Kund·innen?", example: "Hauptstraße 12, 12345 Musterstadt. Parkplätze im Hof." },
  { key: "services", title: "Leistungen", question: "Was bietest du an?", example: "Deine wichtigsten Leistungen mit Dauer." },
  { key: "pricing", title: "Preise", question: "Was kostet es?", example: "Preise oder Preisspannen deiner Leistungen." },
  { key: "booking_rules", title: "Regeln", question: "Welche Regeln gelten?", example: "Absagen bitte bis 24 Stunden vorher." },
  { key: "handoff_rules", title: "Übergabe an das Team", question: "Wann soll dein Team übernehmen?", example: "Bei Beschwerden, Zahlungsfragen und Sonderwünschen." },
];


/** Fragebogen eines Pakets: Paketfragen in ihrer Reihenfolge, fehlende Grundfragen hinten angehängt. */
export function questionnaireFor(pkg: Pick<BranchPackage, "questionnaire"> | null | undefined): BranchQuestion[] {
  const own = pkg?.questionnaire ?? [];
  const keys = new Set(own.map((q) => q.key));
  return [...own, ...COMMON_QUESTIONS.filter((q) => !keys.has(q.key))];
}

/** Sortiert Wissensthemen in der Reihenfolge des Fragebogens (unbekannte ans Ende). */
export function sortByQuestionnaire<T extends { key: string }>(items: T[], questions: BranchQuestion[]): T[] {
  const order = (k: string) => {
    const i = questions.findIndex((q) => q.key === k);
    return i === -1 ? questions.length : i;
  };
  return [...items].sort((a, b) => order(a.key) - order(b.key));
}

/** Ersetzt {business}, {assistant}, {name} … in Vorlagen. Unbekannte Platzhalter bleiben stehen. */
export function fillTemplate(template: string, values: Record<string, string>): string {
  return template.replace(/\{([a-z_]+)\}/g, (m, k: string) => values[k] ?? m);
}

/** Navigation je Buchungsmodell: Lead → „Anfragen“, externer Buchungslink → kein Kalender. */
export function bookingNavLabel(model: BookingModel, v: Vocabulary): string {
  return model === "lead" ? "Anfragen" : v.booking_plural;
}

/** Gruppiert Pakete für Kachelansichten (Registrierung, Landingpage), Reihenfolge nach sort. */
export function groupPackages<T extends { group_code: string; group_name: string; sort: number }>(pkgs: T[]) {
  const groups = new Map<string, { code: string; name: string; items: T[] }>();
  for (const p of [...pkgs].sort((a, b) => a.sort - b.sort)) {
    const g = groups.get(p.group_code) ?? { code: p.group_code, name: p.group_name, items: [] };
    g.items.push(p);
    groups.set(p.group_code, g);
  }
  return [...groups.values()];
}

/** Suche in Kacheln: Name, Gruppe und Wörterbuch (z. B. „Zimmer“ findet Hotel). Umlaut-tolerant. */
export function matchesSearch(
  pkg: { name: string; group_name: string; keywords?: string[]; vocabulary: Pick<Vocabulary, "business" | "resource"> },
  query: string,
): boolean {
  const norm = (s: string) =>
    s.toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss").normalize("NFKD").replace(/[^a-z0-9 ]/g, "");
  const q = norm(query).trim();
  if (!q) return true;
  const hay = norm([pkg.name, pkg.group_name, pkg.vocabulary.business, pkg.vocabulary.resource, ...(pkg.keywords ?? [])].join(" "));
  return q.split(/\s+/).every((part) => hay.includes(part));
}

/** Was die Kachelauswahl von einem Paket braucht (klein halten – geht an den Browser). */
export type BranchTile = Pick<BranchPackage, "code" | "name" | "icon" | "group_code" | "group_name" | "keywords" | "sort" | "booking_model"> & {
  vocabulary: Pick<BranchPackage["vocabulary"], "business" | "resource">;
};

export function toBranchTile(p: BranchPackage): BranchTile {
  return {
    code: p.code,
    name: p.name,
    icon: p.icon,
    group_code: p.group_code,
    group_name: p.group_name,
    keywords: p.keywords,
    sort: p.sort,
    booking_model: p.booking_model,
    vocabulary: { business: p.vocabulary.business, resource: p.vocabulary.resource },
  };
}
