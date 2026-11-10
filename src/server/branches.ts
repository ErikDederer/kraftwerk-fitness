import "server-only";
import { cache } from "react";
import {
  DEFAULT_VOCABULARY,
  questionnaireFor,
  type BranchPackage,
} from "@/domain/branches";
import { parseBranchPackage } from "@/domain/branch-schema";
import type { Db } from "@/server/supabase/clients";

const COLUMNS =
  "code, name, icon, group_code, group_name, keywords, booking_model, vocabulary, questionnaire, services, resources, templates, kpis, lead_fields, suggestions, features, landing_slug, landing, sort";

/** Notfall-Paket, falls die Tabelle (noch) leer ist: neutral, Slot-Modell. */
export const FALLBACK_PACKAGE: BranchPackage = {
  code: "allgemein",
  name: "Dienstleistung",
  icon: "store",
  group_code: "termine",
  group_name: "Termine bei Fachkräften",
  keywords: [],
  booking_model: "slot",
  vocabulary: DEFAULT_VOCABULARY,
  questionnaire: questionnaireFor(null),
  services: [{ code: "termin", name: "Termin", duration_minutes: 30 }],
  resources: [{ name: "Team", kind: "staff", capacity: 1, shared: false }],
  templates: {
    greeting: "Hallo, ich bin {assistant}, die digitale Assistenz (KI) von {business}.",
    reminder: "Hallo {name}, kurze Erinnerung an deinen Termin bei {business}.",
    winback: "Hallo {{1}}, lange nicht gesehen! Bei {business} sind wieder Termine frei. Antworte einfach hier. Keine Nachrichten mehr? Antworte mit STOPP.",
  },
  kpis: ["conversations", "ai_resolved", "bookings", "response_time"],
  lead_fields: [],
  suggestions: ["Wann habt ihr geöffnet?", "Was kostet es?", "Habt ihr morgen einen Termin frei?"],
  features: {},
  landing_slug: null,
  landing: null,
  sort: 9999,
};

/** Ein Paket per Code (je Anfrage zwischengespeichert). Unbekannt → neutrales Paket. */
export const getBranchPackage = cache(async (db: Db, code: string): Promise<BranchPackage> => {
  const { data } = await db.from("branch_packages").select(COLUMNS).eq("code", code).maybeSingle();
  return parseBranchPackage(data) ?? FALLBACK_PACKAGE;
});

/** Alle aktiven Pakete für Kachelansichten (Registrierung, Landingpage). */
export const listBranchPackages = cache(async (db: Db): Promise<BranchPackage[]> => {
  const { data } = await db.from("branch_packages").select(COLUMNS).eq("active", true).order("sort").limit(200);
  return (data ?? []).map(parseBranchPackage).filter((p): p is BranchPackage => p !== null);
});

/** Paket des Betriebs (über branch_code). */
export async function getBusinessPackage(db: Db, businessId: string): Promise<BranchPackage> {
  const { data } = await db.from("businesses").select("branch_code").eq("id", businessId).maybeSingle();
  return getBranchPackage(db, data?.branch_code ?? FALLBACK_PACKAGE.code);
}

/** Schlanke Sicht für Client-Komponenten (BranchProvider). */
export function branchView(pkg: BranchPackage, externalBookingUrl?: string | null): import("@/components/branch/branch-provider").BranchView {
  return {
    code: pkg.code,
    name: pkg.name,
    bookingModel: pkg.booking_model,
    vocabulary: pkg.vocabulary,
    hasCalendar: pkg.booking_model !== "lead" && !externalBookingUrl,
    membershipFlow: pkg.features.membership_flow === true,
    suggestions: pkg.suggestions,
  };
}
