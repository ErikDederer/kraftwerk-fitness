import "server-only";

/**
 * Strukturierte Logs (eine JSON-Zeile je Ereignis) – ohne personenbezogene Daten.
 * Regeln: Es gibt keine Freitext-Meldungen, sondern ein Ereignis (`event`) und wenige technische Felder.
 * Felder, die nach Inhalt oder Person klingen, werden verworfen; Werte, die wie Telefonnummer oder
 * E-Mail-Adresse aussehen, werden unkenntlich gemacht. Fehler erscheinen nur mit Art und bereinigter Meldung.
 */
export type LogLevel = "debug" | "info" | "warn" | "error";
export type LogFields = Record<string, string | number | boolean | null | undefined | Error>;

const FORBIDDEN_KEY = /(name|phone|telefon|email|mail|body|text|message|nachricht|content|inhalt|token|secret|password|passwort|authorization|cookie|address|adresse)/i;
const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PHONE = /\+?\d[\d\s()/.-]{6,}\d/g;
const LONG_SECRET = /\b[A-Za-z0-9_-]{32,}\b/g;

/** Macht Adressen, Nummern und lange Schlüssel in technischen Texten unkenntlich und kürzt sie. */
export function scrub(value: string): string {
  return value.replace(EMAIL, "[email]").replace(LONG_SECRET, "[schlüssel]").replace(PHONE, "[nummer]").slice(0, 200);
}

export function safeFields(fields: LogFields = {}): Record<string, string | number | boolean | null> {
  const out: Record<string, string | number | boolean | null> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined) continue;
    if (value instanceof Error) {
      out[`${key}_type`] = value.name;
      out[`${key}_detail`] = scrub(value.message);
      continue;
    }
    if (FORBIDDEN_KEY.test(key)) continue;
    out[key] = typeof value === "string" ? scrub(value) : value;
  }
  return out;
}

type Sink = (line: string, level: LogLevel) => void;
const consoleSink: Sink = (line, level) => {
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
};
let sink: Sink = consoleSink;
type ErrorReporter = (event: string, fields: Record<string, string | number | boolean | null>) => void;
let reporter: ErrorReporter | null = null;

/** Nur für Tests: Ausgabe umleiten. Ohne Argument wieder die Konsole. */
export function setLogSink(next?: Sink) {
  sink = next ?? consoleSink;
}
/** Fehlerberichte (z. B. Sentry) einhängen; bekommt nur bereits bereinigte Felder. */
export function setErrorReporter(next: ErrorReporter | null) {
  reporter = next;
}

function write(level: LogLevel, event: string, fields?: LogFields) {
  const safe = safeFields(fields);
  sink(JSON.stringify({ ts: new Date().toISOString(), level, event, ...safe }), level);
  if (level === "error" && reporter) {
    try {
      reporter(event, safe);
    } catch {
      /* Fehlerberichte dürfen nie selbst Fehler auslösen */
    }
  }
}

export const log = {
  debug: (event: string, fields?: LogFields) => write("debug", event, fields),
  info: (event: string, fields?: LogFields) => write("info", event, fields),
  warn: (event: string, fields?: LogFields) => write("warn", event, fields),
  error: (event: string, fields?: LogFields) => write("error", event, fields),
};
