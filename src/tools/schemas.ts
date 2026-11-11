import { z } from "zod";
import { SERVICE_CODE_RE, type ToolSpecForModel } from "@/assistant/types";

/**
 * Werkzeuge der Assistenz. Alle Schemas sind strikt (keine zusätzlichen Felder).
 * Kunden-, Betriebs- und Gesprächs-IDs sind bewusst KEINE Argumente – sie stammen
 * ausschließlich aus dem vertrauenswürdigen Serverkontext.
 */

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Format YYYY-MM-DD");
const hm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Format HH:mm");

/** Wissensthema = key eines Wissensbausteins (Fragebogen des Branchenpakets, z. B. opening_hours, check_in_out). */
export const knowledgeTopic = z.string().regex(/^[a-z][a-z0-9_]{1,39}$/, "Unbekanntes Thema");

/** Grundthemen, die jedes Paket kennt. */
export const KNOWLEDGE_TOPICS = [
  "opening_hours",
  "address",
  "services",
  "pricing",
  "booking_rules",
  "what_to_bring",
  "handoff_rules",
] as const;

export const toolSchemas = {
  get_info: z
    .object({ topic: knowledgeTopic.describe("Thema der Betriebsinformation (siehe Liste „Wissensthemen“ im Kontext)") })
    .strict(),
  find_availability: z
    .object({
      service: z.string().regex(SERVICE_CODE_RE).describe("Code der Leistung (siehe „Leistungen“ im Kontext)"),
      date_from: ymd.describe("Erster Tag (Europe/Berlin)"),
      date_to: ymd.describe("Letzter Tag (Europe/Berlin), höchstens 14 Tage nach date_from"),
      time_of_day: z.enum(["morning", "midday", "afternoon", "evening", "any"]),
      around: hm.optional().describe("Wunschuhrzeit, falls genannt"),
      resource_name: z.string().max(60).optional().describe("Nur falls ausdrücklich gewünscht"),
      party_size: z.number().int().min(1).max(50).optional().describe("Personenzahl (Tisch, Gruppe, Kursplätze); Standard 1"),
    })
    .strict(),
  find_stay: z
    .object({
      date_from: ymd.describe("Anreise bzw. erster Miettag (Europe/Berlin)"),
      date_to: ymd.describe("Abreise bzw. letzter Miettag; bei Übernachtungen nach date_from"),
      party_size: z.number().int().min(1).max(50).optional().describe("Personenzahl; Standard 1"),
      resource_name: z.string().max(60).optional().describe("Gewünschte Art oder Einheit, falls genannt (z. B. „Doppel“, „Transporter“)"),
    })
    .strict(),
  select_slot: z.object({ slot_id: z.string().regex(/^S[1-3]$/) }).strict(),
  create_booking: z.object({ slot_id: z.string().regex(/^S[1-3]$/) }).strict(),
  join_waitlist: z.object({}).strict(),
  get_my_bookings: z
    .object({ intent: z.enum(["cancel", "reschedule", "info"]).describe("Was die Kundin möchte: absagen, verschieben oder nur nachsehen") })
    .strict(),
  select_booking: z
    .object({ booking_ref: z.string().regex(/^B[1-3]$/), intent: z.enum(["cancel", "reschedule"]) })
    .strict(),
  cancel_booking: z.object({ booking_ref: z.string().regex(/^B[1-3]$/) }).strict(),
  get_membership_status: z.object({}).strict(),
  get_membership_link: z.object({}).strict(),
  create_inquiry: z
    .object({
      fields: z
        .record(z.string().regex(/^[a-z][a-z0-9_]{1,39}$/), z.string().trim().min(1).max(500))
        .describe("Angaben der Kundin je Feld (siehe „Angaben für eine Anfrage“ im Kontext), z. B. {\"name\":\"…\",\"contact\":\"…\",\"topic\":\"…\"}"),
    })
    .strict(),
  get_booking_link: z.object({}).strict(),
  handoff_to_staff: z.object({ reason: z.string().min(3).max(200) }).strict(),
} as const;

export type ToolName = keyof typeof toolSchemas;
export type ToolArgs<N extends ToolName> = z.infer<(typeof toolSchemas)[N]>;

export const toolDescriptions: Record<ToolName, string> = {
  get_info:
    "Liefert die aktuell hinterlegte Betriebsinformation zu einem Thema. Nur diese Inhalte dürfen für Antworten zu Preisen, Zeiten, Adresse, Leistungen und Regeln verwendet werden.",
  find_availability:
    "Sucht freie Termine. Liefert höchstens drei Vorschläge mit slot_id (S1–S3). Vorher Tag und Tageszeit erfragen.",
  find_stay:
    "Sucht freie Einheiten (Zimmer, Wohnung, Stellplatz, Fahrzeug …) für einen Zeitraum. Liefert höchstens drei Vorschläge mit slot_id (S1–S3). Vorher An- und Abreise bzw. Mietbeginn und -ende erfragen.",
  select_slot:
    "Merkt den vom Kunden gewählten Vorschlag vor und liefert die Details für die Bestätigungsrückfrage. Bucht noch nicht.",
  create_booking:
    "Bucht den zuvor mit select_slot vorgemerkten Termin verbindlich. Nur nach ausdrücklicher Bestätigung des Kunden aufrufen. Erst nach Erfolg darf die Buchung bestätigt werden.",
  join_waitlist:
    "Setzt den Kontakt für den zuletzt erfolglos gesuchten Zeitraum auf die Warteliste. Nur aufrufen, wenn find_availability keine Termine fand (waitlist_possible) UND der Kunde ausdrücklich zugestimmt hat. Der Betrieb meldet sich dann einmal, sobald etwas frei wird.",
  get_my_bookings:
    "Listet die kommenden Buchungen dieses Kontakts (höchstens drei) mit booking_ref (B1–B3). Immer zuerst aufrufen, wenn jemand absagen, verschieben oder den eigenen Termin wissen möchte.",
  select_booking:
    "Merkt eine Buchung aus get_my_bookings zur Absage (intent=cancel) oder zum Verschieben (intent=reschedule) vor. Sagt noch nichts ab. Beim Verschieben danach wie gewohnt einen neuen Termin suchen und buchen – die alte Buchung sagt der Server erst nach der neuen ab.",
  cancel_booking:
    "Sagt die zuvor mit select_booking (intent=cancel) vorgemerkte Buchung verbindlich ab. Nur nach ausdrücklicher Bestätigung des Kunden aufrufen. Erst nach status=cancelled darf die Absage bestätigt werden.",
  get_membership_status: "Liefert den bekannten Status der Online-Anmeldung dieses Kontakts.",
  get_membership_link:
    "Sendet dem Kontakt den Link zur Online-Anmeldung als separate Nachricht. Der Link wird vom Server erzeugt.",
  create_inquiry:
    "Nimmt eine Anfrage für das Team auf (Betriebe ohne Kalender). Erst aufrufen, wenn alle Pflichtangaben vorliegen; fehlende Angaben nennt das Ergebnis. Erst nach status=created darf die Aufnahme bestätigt werden.",
  get_booking_link:
    "Sendet dem Kontakt den Link zur Online-Buchung des Betriebs als separate Nachricht. Der Link wird vom Server gesendet – niemals selbst Links schreiben.",
  handoff_to_staff:
    "Übergibt das Gespräch an das Team (z. B. Wunsch nach einem Menschen, fehlende Informationen, Vertrag, Zahlung, Gesundheit). Beendet die Antwort der Assistenz.",
};

export function toolSpecsForModel(names: readonly ToolName[]): ToolSpecForModel[] {
  return names.map((name) => ({
    name,
    description: toolDescriptions[name],
    parameters: z.toJSONSchema(toolSchemas[name], { target: "draft-7" }) as Record<string, unknown>,
  }));
}

/** Validiert rohe Modell-Argumente (JSON-String) gegen das strikte Schema. */
export function parseToolArgs(
  name: string,
  raw: string,
): { ok: true; name: ToolName; args: unknown } | { ok: false; error: string } {
  if (!(name in toolSchemas)) return { ok: false, error: "Unbekanntes Werkzeug" };
  // Anfragen enthalten Freitext mehrerer Felder – dafür gilt eine höhere Grenze
  if (raw.length > (name === "create_inquiry" ? 8000 : 2000)) return { ok: false, error: "Argumente zu lang" };
  let json: unknown;
  try {
    json = raw.trim() === "" ? {} : JSON.parse(raw);
  } catch {
    return { ok: false, error: "Argumente sind kein gültiges JSON" };
  }
  const parsed = toolSchemas[name as ToolName].safeParse(json);
  if (!parsed.success) return { ok: false, error: "Ungültige Argumente" };
  return { ok: true, name: name as ToolName, args: parsed.data };
}
