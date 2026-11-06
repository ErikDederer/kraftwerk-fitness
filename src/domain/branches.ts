import { z } from "zod";

/**
 * Branchenpakete: Alles, was sich zwischen Branchen unterscheidet, sind Daten (Tabelle branch_packages).
 * Der Code kennt nur drei Buchungsmodelle und ein Wörterbuch – keine Branchenbegriffe.
 */

export const BOOKING_MODELS = ["slot", "stay", "lead"] as const;
export type BookingModel = (typeof BOOKING_MODELS)[number];

/** Arten buchbarer Ressourcen. Slot: staff/table/room/bay, Stay: room/vehicle/boat/unit. */
export const RESOURCE_KINDS = ["staff", "table", "room", "bay", "vehicle", "boat", "unit"] as const;
export type ResourceKind = (typeof RESOURCE_KINDS)[number];

const text = z.string().trim().min(1).max(80);

export const vocabularySchema = z.object({
  /** „Studio“, „Salon“, „Hotel“, „Restaurant“, „Betrieb“ */
  business: text,
  /** „dein Studio“ / „dein Salon“ (Nominativ) */
  business_your: text,
  /** „dein Studio“ / „deinen Salon“ (Akkusativ) */
  business_your_acc: text,
  /** „deinem Studio“ / „deiner Pension“ (Dativ) */
  business_your_dat: text,
  /** „unserem Studio“ / „unserer Pension“ (Dativ, in Kundentexten) */
  business_our_dat: text,
  /** „Trainer·in“, „Stylist·in“, „Tisch“, „Zimmer“, „Fahrzeug“ */
  resource: text,
  resource_plural: text,
  /** „Termin“, „Reservierung“, „Buchung“, „Anfrage“ */
  booking: text,
  booking_plural: text,
  /** „buchen“, „reservieren“, „anfragen“ */
  booking_verb: text,
  /** „Kund·in“, „Gast“, „Mitglied“ */
  customer: text,
  customer_plural: text,
  /** Erstes Angebot der Assistentin, z. B. „Probetraining“, „Beratungstermin“, „Tisch“ */
  intro_service: text,
});
export type Vocabulary = z.infer<typeof vocabularySchema>;

export const questionSchema = z.object({
  key: z.string().regex(/^[a-z][a-z0-9_]{1,39}$/),
  title: text,
  question: z.string().trim().min(3).max(160),
  example: z.string().trim().max(400),
});
export type BranchQuestion = z.infer<typeof questionSchema>;

export const serviceSchema = z.object({
  code: z.string().regex(/^[a-z][a-z0-9_-]{1,39}$/),
  name: text,
  duration_minutes: z.number().int().min(5).max(24 * 60),
  capacity: z.number().int().min(1).max(500).optional(),
});

export const resourceSchema = z.object({
  name: text,
  kind: z.enum(RESOURCE_KINDS),
  capacity: z.number().int().min(1).max(500).default(1),
});

export const leadFieldSchema = z.object({
  key: z.string().regex(/^[a-z][a-z0-9_]{1,39}$/),
  label: text,
  required: z.boolean().default(false),
});

export const templatesSchema = z.object({
  greeting: z.string().trim().max(500),
  reminder: z.string().trim().max(500),
  winback: z.string().trim().max(700),
});

export const KPI_KEYS = ["conversations", "ai_resolved", "bookings", "leads", "response_time", "handoffs", "nights"] as const;
export type KpiKey = (typeof KPI_KEYS)[number];

export const landingSchema = z.object({
  title: z.string().max(90),
  headline: z.string().max(120),
  subline: z.string().max(260),
  pains: z.array(z.object({ title: z.string().max(80), text: z.string().max(240) })).max(6),
  solutions: z.array(z.object({ title: z.string().max(80), text: z.string().max(240) })).max(6),
  chat: z.array(z.object({ from: z.enum(["customer", "assistant"]), text: z.string().max(300) })).max(10),
  meta_description: z.string().max(170),
});
export type Landing = z.infer<typeof landingSchema>;

export const branchPackageSchema = z.object({
  code: z.string().regex(/^[a-z][a-z0-9_]{1,39}$/),
  name: z.string().min(2).max(60),
  icon: z.string().min(1).max(40),
  group_code: z.string().min(1),
  group_name: z.string().min(1),
  keywords: z.array(z.string()).default([]),
  booking_model: z.enum(BOOKING_MODELS),
  vocabulary: vocabularySchema,
  questionnaire: z.array(questionSchema).max(20),
  services: z.array(serviceSchema).max(20),
  resources: z.array(resourceSchema).max(30),
  templates: templatesSchema,
  kpis: z.array(z.enum(KPI_KEYS)).max(6),
  lead_fields: z.array(leadFieldSchema).max(12),
  features: z.object({ membership_flow: z.boolean().optional() }).catchall(z.unknown()),
  landing_slug: z.string().nullable(),
  landing: landingSchema.nullable(),
  sort: z.number().int(),
});
export type BranchPackage = z.infer<typeof branchPackageSchema>;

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

export function parseBranchPackage(row: unknown): BranchPackage | null {
  const r = branchPackageSchema.safeParse(row);
  return r.success ? r.data : null;
}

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
export function matchesSearch(pkg: Pick<BranchPackage, "name" | "group_name" | "vocabulary"> & { keywords?: string[] }, query: string): boolean {
  const norm = (s: string) =>
    s.toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss").normalize("NFKD").replace(/[^a-z0-9 ]/g, "");
  const q = norm(query).trim();
  if (!q) return true;
  const hay = norm([pkg.name, pkg.group_name, pkg.vocabulary.business, pkg.vocabulary.resource, ...(pkg.keywords ?? [])].join(" "));
  return q.split(/\s+/).every((part) => hay.includes(part));
}
