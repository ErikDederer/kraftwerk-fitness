import { z } from "zod";
import { BOOKING_MODELS, KPI_KEYS, RESOURCE_KINDS } from "./branches";
export type { BookingModel, KpiKey, ResourceKind } from "./branches";

// Schemas der Branchenpakete (Server, Generator). Reine Hilfsfunktionen ohne zod: ./branches.ts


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
  /** Online-Abschluss (nur Pakete mit membership_flow), z. B. „Mitgliedschaft“ */
  signup: text.optional(),
  /** Aufruf dazu, z. B. „Mitglied werden“ */
  signup_cta: text.optional(),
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
  /** Plätze werden geteilt (Kurs) statt die Ressource exklusiv zu belegen (Termin, Tisch, Raum) */
  shared: z.boolean().default(false),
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
  suggestions: z.array(z.string().trim().min(3).max(120)).max(6).default([]),
  features: z.object({ membership_flow: z.boolean().optional() }).catchall(z.unknown()),
  landing_slug: z.string().nullable(),
  landing: landingSchema.nullable(),
  sort: z.number().int(),
});
export type BranchPackage = z.infer<typeof branchPackageSchema>;


export function parseBranchPackage(row: unknown): BranchPackage | null {
  const r = branchPackageSchema.safeParse(row);
  return r.success ? r.data : null;
}
