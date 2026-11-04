/**
 * Kontakt-Import (Excel/CSV): Spalten erkennen, Werte normalisieren, Einwilligung auswerten.
 * Rein und unit-getestet; das Speichern übernimmt src/server/campaigns/import.ts.
 *
 * Erwartete Spalten (Groß-/Kleinschreibung egal, Varianten erlaubt):
 *   Name · Telefon · Einwilligung (ja/nein) · Einwilligungsdatum (optional) · Letzter Besuch (optional) · Status (optional)
 */

export type ImportRow = {
  line: number;
  name: string;
  phone: string;
  marketingConsent: boolean;
  consentAt: Date | null;
  lastVisitAt: Date | null;
  lifecycle: "lead" | "member";
};

export type ImportIssue = { line: number; reason: string };

export const MAX_IMPORT_ROWS = 5000;

const HEADERS: Record<keyof Omit<ImportRow, "line">, string[]> = {
  name: ["name", "vollständiger name", "kontakt", "kunde", "mitglied"],
  phone: ["telefon", "telefonnummer", "handy", "mobil", "mobilnummer", "whatsapp", "phone"],
  marketingConsent: ["einwilligung", "marketing", "einwilligung marketing", "werbeeinwilligung", "opt-in", "optin", "consent"],
  consentAt: ["einwilligungsdatum", "einwilligung am", "consent date"],
  lastVisitAt: ["letzter besuch", "letzter check-in", "letzter checkin", "last visit"],
  lifecycle: ["status", "typ", "art"],
};

const norm = (s: unknown) => String(s ?? "").trim().toLowerCase().replace(/\s+/g, " ");

export function mapHeaders(header: unknown[]): { map: Partial<Record<keyof typeof HEADERS, number>>; missing: string[] } {
  const map: Partial<Record<keyof typeof HEADERS, number>> = {};
  header.forEach((h, i) => {
    const n = norm(h);
    for (const [key, variants] of Object.entries(HEADERS) as [keyof typeof HEADERS, string[]][]) {
      if (map[key] === undefined && variants.includes(n)) map[key] = i;
    }
  });
  const missing = (["name", "phone", "marketingConsent"] as const).filter((k) => map[k] === undefined).map((k) =>
    k === "name" ? "Name" : k === "phone" ? "Telefon" : "Einwilligung",
  );
  return { map, missing };
}

/** Deutsche Nummern ins E.164-Format (+49…); andere Länder nur mit führendem + bzw. 00. */
export function normalizePhone(raw: unknown): string | null {
  let s = String(raw ?? "").trim();
  if (!s) return null;
  if (typeof raw === "number") s = String(Math.trunc(raw));
  s = s.replace(/[\s()./-]/g, "");
  if (s.startsWith("00")) s = `+${s.slice(2)}`;
  else if (s.startsWith("0")) s = `+49${s.slice(1)}`;
  else if (/^49\d{8,}$/.test(s)) s = `+${s}`;
  return /^\+[1-9][0-9]{6,14}$/.test(s) ? s : null;
}

/** Nur ein eindeutiges „Ja“ zählt als Einwilligung. Leer/unklar = keine Einwilligung. */
export function parseConsent(raw: unknown): boolean {
  if (raw === true || raw === 1) return true;
  return ["ja", "j", "yes", "y", "true", "wahr", "1", "x", "✓", "erteilt"].includes(norm(raw));
}

export function parseDate(raw: unknown): Date | null {
  if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? null : raw;
  const s = String(raw ?? "").trim();
  if (!s) return null;
  let m = /^(\d{1,2})\.(\d{1,2})\.(\d{2,4})$/.exec(s);
  if (m) {
    const year = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    const d = new Date(Date.UTC(year, Number(m[2]) - 1, Number(m[1]), 12));
    return Number.isNaN(d.getTime()) ? null : d;
  }
  m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) {
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12));
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

export function parseRows(rows: unknown[][]): { rows: ImportRow[]; issues: ImportIssue[]; error?: string } {
  const headerIndex = rows.findIndex((r) => r.some((c) => norm(c) !== ""));
  if (headerIndex < 0) return { rows: [], issues: [], error: "Die Datei ist leer." };
  const { map, missing } = mapHeaders(rows[headerIndex]);
  if (missing.length) return { rows: [], issues: [], error: `Fehlende Spalten: ${missing.join(", ")}` };
  const body = rows.slice(headerIndex + 1);
  if (body.length > MAX_IMPORT_ROWS) return { rows: [], issues: [], error: `Höchstens ${MAX_IMPORT_ROWS} Zeilen pro Import.` };

  const out: ImportRow[] = [];
  const issues: ImportIssue[] = [];
  const seen = new Set<string>();
  body.forEach((r, i) => {
    const line = headerIndex + i + 2;
    if (r.every((c) => norm(c) === "")) return;
    const name = String(r[map.name!] ?? "").trim().slice(0, 120);
    const phone = normalizePhone(r[map.phone!]);
    if (!name) return void issues.push({ line, reason: "Name fehlt" });
    if (!phone) return void issues.push({ line, reason: "Telefonnummer ungültig" });
    if (seen.has(phone)) return void issues.push({ line, reason: "Telefonnummer doppelt" });
    seen.add(phone);
    const status = map.lifecycle !== undefined ? norm(r[map.lifecycle]) : "";
    out.push({
      line,
      name,
      phone,
      marketingConsent: parseConsent(r[map.marketingConsent!]),
      consentAt: map.consentAt !== undefined ? parseDate(r[map.consentAt]) : null,
      lastVisitAt: map.lastVisitAt !== undefined ? parseDate(r[map.lastVisitAt]) : null,
      lifecycle: /mitglied|member|aktiv/.test(status) ? "member" : "lead",
    });
  });
  return { rows: out, issues };
}

/** Einfacher CSV-Parser (Trennzeichen ; oder , automatisch, Anführungszeichen, BOM). */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, "");
  const firstLine = src.split(/\r?\n/, 1)[0] ?? "";
  const sep = (firstLine.match(/;/g)?.length ?? 0) >= (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}
