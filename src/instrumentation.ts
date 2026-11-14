import type { Instrumentation } from "next";

/** Einmal je Serverstart: optionale Fehlerberichte (Sentry) einschalten. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const [{ getConfigResult }, { installErrorReporting }] = await Promise.all([import("@/server/config"), import("@/server/sentry")]);
  const result = getConfigResult();
  if (result.ok) installErrorReporting(result.config);
}

/**
 * Unbehandelte Serverfehler als strukturierte Zeile – nur Fehlerart, Route und Art der Anfrage.
 * Pfade mit Kennungen, Kopfzeilen und Inhalte der Anfrage werden bewusst nicht geloggt.
 */
export const onRequestError: Instrumentation.onRequestError = async (err, _request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { log } = await import("@/server/log");
  // Abgebrochene Übertragungen (jemand verlässt die Seite, während sie lädt) sind kein Fehler der App
  if (err instanceof Error && /destination stream errored|aborted|ECONNRESET/i.test(err.message)) {
    log.info("request.aborted", { route: context.routePath, kind: context.routeType });
    return;
  }
  log.error("request.failed", {
    error: err instanceof Error ? err : new Error("unbekannt"),
    route: context.routePath,
    kind: context.routeType,
    digest: typeof err === "object" && err !== null && "digest" in err ? String(err.digest) : undefined,
  });
};
