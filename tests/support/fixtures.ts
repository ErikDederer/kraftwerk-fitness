import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Vertragstests ohne Netz: Antworten aus `tests/fixtures/<anbieter>/<name>.json` (Beispiele aus der offiziellen Doku
 * des Anbieters) werden über ein Fake-`fetch` ausgeliefert; jede Anfrage wird zum Prüfen aufgezeichnet.
 */
export function fixture<T = unknown>(provider: string, name: string): T {
  return JSON.parse(readFileSync(join(process.cwd(), "tests/fixtures", provider, `${name}.json`), "utf8")) as T;
}

export type RecordedRequest = { url: string; method: string; headers: Record<string, string>; body: string | null };
export type Reply = { status?: number; json?: unknown; text?: string; headers?: Record<string, string> } | Error;

/**
 * Fake-`fetch`: `routes` ordnet „METHODE Pfad-Anfang“ einer Antwort oder einer Folge von Antworten zu
 * (Folge = erst Fehler, dann Erfolg → Wiederholungen prüfen). Unbekannte Aufrufe scheitern laut.
 */
export function fakeFetch(routes: Record<string, Reply | Reply[]>) {
  const calls: RecordedRequest[] = [];
  const counters = new Map<string, number>();
  const impl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method ?? "GET").toUpperCase();
    // SDKs übergeben ein Headers-Objekt, unser Client ein einfaches Objekt – beides normalisieren
    const headers: Record<string, string> = {};
    new Headers(init?.headers as HeadersInit | undefined).forEach((v, k) => (headers[k.toLowerCase()] = v));
    calls.push({ url, method, headers, body: typeof init?.body === "string" ? init.body : null });
    const path = new URL(url).pathname + new URL(url).search;
    const key = Object.keys(routes)
      .filter((k) => {
        const [m, p] = k.split(" ");
        return m === method && (url.startsWith(p) || path.startsWith(p));
      })
      .sort((a, b) => b.length - a.length)[0];
    if (!key) throw new Error(`Unerwarteter Aufruf im Vertragstest: ${method} ${url}`);
    const route = routes[key];
    const n = counters.get(key) ?? 0;
    counters.set(key, n + 1);
    const reply = Array.isArray(route) ? route[Math.min(n, route.length - 1)] : route;
    if (reply instanceof Error) throw reply;
    const body = reply.text ?? (reply.json === undefined ? "" : JSON.stringify(reply.json));
    const status = reply.status ?? 200;
    // 204/304 dürfen keinen Körper haben
    return new Response(status === 204 || status === 304 ? null : body, { status, headers: { "content-type": "application/json", ...reply.headers } });
  }) as typeof fetch;
  return { fetch: impl, calls };
}
