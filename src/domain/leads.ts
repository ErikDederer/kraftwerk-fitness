/**
 * Anfragen (Lead-Modus): Welche Angaben eine Anfrage braucht, bestimmt das Branchenpaket (lead_fields).
 * Reine Logik ohne Server-Abhängigkeiten – wird von Werkzeug, Demo-Modell und UI genutzt.
 */

export type LeadField = { key: string; label: string; required: boolean };

export const LEAD_VALUE_MAX = 500;

export const INQUIRY_STATUSES = ["new", "in_progress", "done"] as const;
export type InquiryStatus = (typeof INQUIRY_STATUSES)[number];
export const INQUIRY_STATUS_LABEL: Record<InquiryStatus, string> = { new: "Neu", in_progress: "In Arbeit", done: "Erledigt" };

export function isInquiryStatus(v: unknown): v is InquiryStatus {
  return typeof v === "string" && (INQUIRY_STATUSES as readonly string[]).includes(v);
}

/** Bereinigt Angaben: nur Felder des Pakets, getrimmt, gekürzt, ohne leere Werte. */
export function cleanLeadFields(raw: Record<string, unknown>, spec: readonly LeadField[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of spec) {
    const v = raw[f.key];
    if (typeof v !== "string") continue;
    const t = v.replace(/\s+/g, " ").trim().slice(0, LEAD_VALUE_MAX);
    if (t) out[f.key] = t;
  }
  return out;
}

/** Pflichtfelder, die noch fehlen (in der Reihenfolge des Pakets). */
export function missingLeadFields(fields: Record<string, string>, spec: readonly LeadField[]): LeadField[] {
  return spec.filter((f) => f.required && !fields[f.key]?.trim());
}

/** Sieht der Text nach Telefonnummer oder E-Mail-Adresse aus? (Feld „contact“) */
export function looksLikeContact(text: string): boolean {
  const t = text.trim();
  if (/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(t) || /[^\s@]+@[^\s@]+\.[a-z]{2,}/i.test(t)) return true;
  return t.replace(/[^\d]/g, "").length >= 6;
}

/** Anzeigename aus dem Kanal, sofern er ein echter Name ist (nicht „Besucher 4711“, keine Nummer). */
export function usableContactName(displayName: string | null | undefined): string | undefined {
  const n = displayName?.trim();
  if (!n || /^(kontakt|unbekannt|gelöschter kontakt|whatsapp|besucher|gast|visitor)\b/i.test(n) || /\d{3,}/.test(n) || /\(test\b/i.test(n)) return undefined;
  return n.slice(0, 120);
}

/** Rückfrage zu einem Feld. Bekannte Schlüssel haben eine natürliche Formulierung, sonst das Label. */
export function leadQuestion(field: LeadField, sie = false): string {
  const known: Record<string, [string, string]> = {
    name: ["Wie heißt du?", "Wie ist Ihr Name?"],
    contact: [
      "Unter welcher Telefonnummer oder E-Mail-Adresse erreichen wir dich?",
      "Unter welcher Telefonnummer oder E-Mail-Adresse erreichen wir Sie?",
    ],
    topic: ["Worum geht es genau? Beschreib es gern in ein, zwei Sätzen.", "Worum geht es genau? Beschreiben Sie es gern in ein, zwei Sätzen."],
    location: ["In welchem Ort bzw. unter welcher PLZ?", "In welchem Ort bzw. unter welcher PLZ?"],
    timeframe: ["Wann passt es dir am besten?", "Wann passt es Ihnen am besten?"],
  };
  const k = known[field.key];
  if (k) return sie ? k[1] : k[0];
  return field.label.trim().endsWith("?") ? field.label.trim() : `${field.label}?`;
}

/** Zeilen „Label: Wert“ in der Reihenfolge des Pakets (für Zusammenfassung und Liste). */
export function leadSummary(fields: Record<string, string>, spec: readonly LeadField[]): { key: string; label: string; value: string }[] {
  return spec.filter((f) => fields[f.key]).map((f) => ({ key: f.key, label: f.label.replace(/\?$/, ""), value: fields[f.key] }));
}
