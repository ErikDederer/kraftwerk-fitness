import "server-only";

/**
 * Gemeinsamer HTTP-Client für alle externen Anbindungen: Zeitlimit, begrenzte Wiederholungen mit Backoff
 * bei 429 und 5xx (beachtet `Retry-After`), keine Wiederholung bei 4xx. Fehler tragen eine Art, aus der die
 * Oberfläche einen verständlichen Satz macht – nie Antwortinhalte des Anbieters (könnten Personendaten enthalten).
 */

export type ConnectorErrorKind = "auth" | "rate_limit" | "timeout" | "server" | "client" | "network" | "invalid_response";

export class ConnectorError extends Error {
  constructor(
    readonly kind: ConnectorErrorKind,
    readonly provider: string,
    readonly status?: number,
    readonly retryAfterMs?: number,
  ) {
    super(`${provider}: ${kind}${status ? ` (${status})` : ""}`);
    this.name = "ConnectorError";
  }
}

/** Ein Satz mit Lösung je Fehlerart – für Status-Karten und `connections.last_error`. */
export function connectorErrorMessage(e: unknown): string {
  if (!(e instanceof ConnectorError)) return "Unerwarteter Fehler. Wir versuchen es automatisch erneut.";
  switch (e.kind) {
    case "auth":
      return "Zugang abgelaufen oder widerrufen. Bitte neu verbinden.";
    case "rate_limit":
      return "Der Anbieter begrenzt gerade die Anfragen. Wir versuchen es automatisch später erneut.";
    case "timeout":
    case "network":
      return "Der Anbieter ist gerade nicht erreichbar. Wir versuchen es automatisch erneut.";
    case "server":
      return "Der Anbieter meldet eine Störung. Wir versuchen es automatisch erneut.";
    case "invalid_response":
      return "Der Anbieter hat unerwartet geantwortet. Bitte melde dich beim Support, falls das so bleibt.";
    case "client":
      return "Die Anfrage wurde vom Anbieter abgelehnt. Bitte prüfe die Verbindung oder verbinde neu.";
  }
}

export type ConnectorRequest = {
  provider: string;
  url: string;
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  headers?: Record<string, string>;
  /** Wird als JSON gesendet */
  json?: unknown;
  /** Formular-Daten (OAuth-Token-Endpunkte) */
  form?: Record<string, string>;
  timeoutMs?: number;
  /** Zusätzliche Versuche bei 429/5xx/Netzfehler (Standard 2). Nicht idempotente Aufrufe: 0 setzen. */
  retries?: number;
  /**
   * Fehlerart aus Status UND Antwort bestimmen, wo der Status allein täuscht (z. B. Google: 403 mit Grund
   * „rateLimitExceeded“ ist ein Rate-Limit, kein Berechtigungsfehler). Die Antwort wird nur hier ausgewertet
   * und nie gespeichert oder protokolliert.
   */
  inspectError?: (status: number, body: unknown) => ConnectorErrorKind | undefined;
  /** Nur für Tests */
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
};

const MAX_RETRY_AFTER_MS = 20_000;

/** `Retry-After` als Sekunden oder HTTP-Datum → Millisekunden (begrenzt). */
export function parseRetryAfter(value: string | null, now = Date.now()): number | undefined {
  if (!value) return undefined;
  const seconds = Number(value);
  const ms = Number.isFinite(seconds) ? seconds * 1000 : new Date(value).getTime() - now;
  if (!Number.isFinite(ms) || ms < 0) return undefined;
  return Math.min(ms, MAX_RETRY_AFTER_MS);
}

function kindForStatus(status: number): ConnectorErrorKind {
  if (status === 401 || status === 403) return "auth";
  if (status === 429) return "rate_limit";
  if (status >= 500) return "server";
  return "client";
}

/** Führt die Anfrage aus und liefert die Antwort als JSON (leerer Körper → null). */
export async function connectorFetch<T = unknown>(req: ConnectorRequest): Promise<T> {
  const doFetch = req.fetch ?? fetch;
  const sleep = req.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const retries = req.retries ?? 2;
  const headers: Record<string, string> = { accept: "application/json", ...req.headers };
  let body: string | undefined;
  if (req.json !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(req.json);
  } else if (req.form) {
    headers["content-type"] = "application/x-www-form-urlencoded";
    body = new URLSearchParams(req.form).toString();
  }

  let last: ConnectorError | undefined;
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt > 0) await sleep(last?.retryAfterMs ?? Math.min(500 * 2 ** (attempt - 1), 4000));
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), req.timeoutMs ?? 10_000);
    try {
      const res = await doFetch(req.url, { method: req.method ?? "GET", headers, body, signal: controller.signal, redirect: "error" });
      if (res.ok) {
        const text = await res.text();
        if (!text.trim()) return null as T;
        try {
          return JSON.parse(text) as T;
        } catch {
          throw new ConnectorError("invalid_response", req.provider, res.status);
        }
      }
      let kind = kindForStatus(res.status);
      if (req.inspectError) {
        const parsed = await res
          .text()
          .then((t) => JSON.parse(t) as unknown)
          .catch(() => undefined);
        kind = req.inspectError(res.status, parsed) ?? kind;
      } else {
        // Antwortkörper verwerfen (nicht protokollieren – kann Personendaten enthalten)
        await res.body?.cancel().catch(() => undefined);
      }
      last = new ConnectorError(kind, req.provider, res.status, parseRetryAfter(res.headers.get("retry-after")));
      if (kind !== "rate_limit" && kind !== "server") throw last;
    } catch (e) {
      if (e instanceof ConnectorError) {
        if (e.kind !== "rate_limit" && e.kind !== "server") throw e;
        last = e;
      } else {
        last = new ConnectorError(controller.signal.aborted ? "timeout" : "network", req.provider);
      }
    } finally {
      clearTimeout(timer);
    }
  }
  throw last ?? new ConnectorError("network", req.provider);
}
