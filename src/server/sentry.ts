import "server-only";
import { randomUUID } from "node:crypto";
import type { AppConfig } from "@/server/config";
import { setErrorReporter } from "@/server/log";

/**
 * Optionaler Sentry-Anschluss ohne SDK: Fehlerereignisse gehen als „Envelope“ an die im DSN genannte Instanz
 * (https://develop.sentry.dev/sdk/envelopes/). Gesendet werden nur das Ereignis und bereits bereinigte
 * technische Felder aus dem Logger – keine Anfragedaten, keine Nutzer, keine Inhalte.
 */
export function parseDsn(dsn: string): { key: string; url: string } | null {
  try {
    const u = new URL(dsn);
    const project = u.pathname.replace(/^\//, "");
    if (!u.username || !/^\d+$/.test(project)) return null;
    return { key: u.username, url: `${u.protocol}//${u.host}/api/${project}/envelope/` };
  } catch {
    return null;
  }
}

export function createSentryReporter(dsn: string, opts: { fetch?: typeof fetch; environment?: string } = {}) {
  const target = parseDsn(dsn);
  if (!target) return null;
  const doFetch = opts.fetch ?? fetch;
  return (event: string, fields: Record<string, string | number | boolean | null>) => {
    const id = randomUUID().replaceAll("-", "");
    const now = new Date().toISOString();
    const type = typeof fields.error_type === "string" ? fields.error_type : "Error";
    const value = typeof fields.error_detail === "string" ? fields.error_detail : event;
    const payload = {
      event_id: id,
      timestamp: now,
      platform: "node",
      level: "error",
      environment: opts.environment ?? "production",
      message: event,
      exception: { values: [{ type, value }] },
      tags: Object.fromEntries(Object.entries(fields).filter(([k]) => !k.startsWith("error_")).map(([k, v]) => [k, String(v)])),
    };
    const body = `${JSON.stringify({ event_id: id, sent_at: now })}\n${JSON.stringify({ type: "event" })}\n${JSON.stringify(payload)}\n`;
    // bewusst nicht abgewartet: Ein langsames Sentry darf keine Anfrage aufhalten
    void doFetch(target.url, {
      method: "POST",
      headers: { "Content-Type": "application/x-sentry-envelope", "X-Sentry-Auth": `Sentry sentry_version=7, sentry_client=tresen/1.0, sentry_key=${target.key}` },
      body,
      signal: AbortSignal.timeout(3000),
    }).catch(() => undefined);
  };
}

let installed = false;
/** Einmal je Prozess: Fehlerberichte einschalten, wenn SENTRY_DSN gesetzt ist. */
export function installErrorReporting(config: AppConfig) {
  if (installed) return;
  installed = true;
  if (config.sentryDsn) setErrorReporter(createSentryReporter(config.sentryDsn, { environment: config.mode }));
}
