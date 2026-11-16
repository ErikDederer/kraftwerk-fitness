import "server-only";
import { strToU8, zipSync, type Zippable } from "fflate";
import type { Db } from "@/server/supabase/clients";

/**
 * Datenexport eines Betriebs (Einstellungen → Daten & Konto): ein ZIP mit je einer CSV (für Excel) und einer
 * JSON-Datei je Bereich. Gelesen wird mit dem Client der angemeldeten Person – RLS gilt zusätzlich zum Filter.
 * Interne Felder (Zustand der Assistentin, Suchtexte, technische Schlüssel) bleiben draußen.
 */
export const EXPORT_TABLES = [
  { file: "kontakte", table: "contacts", columns: "id, display_name, phone, source, lifecycle, notes, anonymized_at, last_visit_at, is_test, created_at, updated_at", order: "created_at" },
  { file: "gespraeche", table: "conversations", columns: "id, contact_id, channel, status, language, summary, handoff_reason, last_message_at, created_at", order: "created_at" },
  { file: "nachrichten", table: "messages", columns: "id, conversation_id, role, body, delivery_status, created_at", order: "created_at" },
  { file: "buchungen", table: "bookings", columns: "id, contact_id, conversation_id, resource_id, service_id, kind, starts_at, ends_at, status, party_size, is_test, cancelled_at, reminder_status, review_status, created_at", order: "starts_at" },
  { file: "anfragen", table: "inquiries", columns: "id, contact_id, conversation_id, fields, status, is_test, created_at, updated_at", order: "created_at" },
  { file: "einwilligungen", table: "communication_permissions", columns: "id, contact_id, kind, status, source, consent_at, consent_method, consent_note, evidence_message_id, updated_at", order: "updated_at" },
  { file: "warteliste", table: "waitlist_entries", columns: "id, contact_id, service_id, date_from, date_to, time_of_day, party_size, status, note, is_test, created_at", order: "created_at" },
  { file: "anzahlungen", table: "booking_deposits", columns: "id, booking_id, amount_cents, currency, status, expires_at, paid_at, created_at", order: "created_at" },
  { file: "leistungen", table: "services", columns: "id, code, name, duration_minutes, max_party, deposit_cents, active", order: "sort" },
  { file: "ressourcen", table: "resources", columns: "id, name, kind, capacity, shared, active", order: "sort" },
] as const;

const PAGE = 1000;
const MAX_ROWS = 200_000;

type Row = Record<string, unknown>;

async function readAll(db: Db, table: string, columns: string, order: string, businessId: string): Promise<Row[]> {
  const rows: Row[] = [];
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    const { data, error } = await db
      .from(table as never)
      .select(columns)
      .eq("business_id", businessId)
      .order(order)
      .order("id")
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`Export: ${table} konnte nicht gelesen werden`);
    rows.push(...((data ?? []) as Row[]));
    if (!data || data.length < PAGE) break;
  }
  return rows;
}

/** CSV mit Semikolon und BOM – öffnet in deutschem Excel ohne Umwege. Formeln werden entschärft. */
export function toCsv(rows: Row[], columns: string[]): string {
  const cell = (v: unknown): string => {
    if (v === null || v === undefined) return "";
    let s = typeof v === "object" ? JSON.stringify(v) : String(v);
    // CSV-Injection: Zellen, die Excel als Formel lesen würde, mit Apostroph beginnen
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return `\uFEFF${[columns.join(";"), ...rows.map((r) => columns.map((c) => cell(r[c])).join(";"))].join("\r\n")}\r\n`;
}

export async function buildBusinessExport(db: Db, business: { id: string; name: string }, now = new Date()): Promise<{ zip: Uint8Array; counts: Record<string, number> }> {
  const files: Zippable = {};
  const counts: Record<string, number> = {};
  for (const t of EXPORT_TABLES) {
    const rows = await readAll(db, t.table, t.columns, t.order, business.id);
    const columns = t.columns.split(",").map((c) => c.trim());
    files[`${t.file}.csv`] = strToU8(toCsv(rows, columns));
    files[`${t.file}.json`] = strToU8(JSON.stringify(rows, null, 2));
    counts[t.file] = rows.length;
  }
  files["LIESMICH.txt"] = strToU8(
    [
      `Datenexport ${business.name}`,
      `Erstellt: ${now.toISOString()}`,
      "",
      "Je Bereich eine CSV-Datei (Semikolon, UTF-8, für Excel) und eine JSON-Datei mit denselben Daten.",
      "Verknüpfungen über die IDs: contact_id → kontakte, conversation_id → gespraeche, service_id → leistungen, resource_id → ressourcen.",
      "",
      ...Object.entries(counts).map(([k, v]) => `${k}: ${v}`),
    ].join("\r\n"),
  );
  return { zip: zipSync(files, { level: 6, mtime: now }), counts };
}
