import { describe, expect, it } from "vitest";
import { ConnectorError, connectorErrorMessage, connectorFetch, parseRetryAfter } from "@/server/connectors/http";
import { fakeFetch } from "../support/fixtures";

const base = { provider: "test", url: "https://api.example.test/v1/thing" };
const noSleep = () => {
  const waits: number[] = [];
  return { waits, sleep: async (ms: number) => void waits.push(ms) };
};

describe("connectorFetch", () => {
  it("Erfolg: JSON zurück; JSON-Körper und Kopfzeilen werden gesetzt", async () => {
    const f = fakeFetch({ "POST /v1/thing": { json: { ok: true } } });
    const r = await connectorFetch<{ ok: boolean }>({ ...base, method: "POST", json: { a: 1 }, headers: { authorization: "Bearer x" }, fetch: f.fetch });
    expect(r).toEqual({ ok: true });
    expect(f.calls[0]).toMatchObject({ method: "POST", body: '{"a":1}' });
    expect(f.calls[0].headers).toMatchObject({ "content-type": "application/json", authorization: "Bearer x", accept: "application/json" });
  });

  it("Formular-Daten für Token-Endpunkte; leere Antwort → null", async () => {
    const f = fakeFetch({ "POST /v1/thing": { status: 204 } });
    expect(await connectorFetch({ ...base, method: "POST", form: { grant_type: "refresh_token", refresh_token: "r" }, fetch: f.fetch })).toBeNull();
    expect(f.calls[0].headers["content-type"]).toBe("application/x-www-form-urlencoded");
    expect(f.calls[0].body).toBe("grant_type=refresh_token&refresh_token=r");
  });

  it("429 mit Retry-After: wartet die genannte Zeit und wiederholt", async () => {
    const f = fakeFetch({ "GET /v1/thing": [{ status: 429, headers: { "retry-after": "2" } }, { json: { ok: 1 } }] });
    const s = noSleep();
    expect(await connectorFetch({ ...base, fetch: f.fetch, sleep: s.sleep })).toEqual({ ok: 1 });
    expect(f.calls).toHaveLength(2);
    expect(s.waits).toEqual([2000]);
  });

  it("5xx: Backoff 500 ms, 1 s – nach den Wiederholungen Fehler „server“", async () => {
    const f = fakeFetch({ "GET /v1/thing": { status: 503 } });
    const s = noSleep();
    await expect(connectorFetch({ ...base, fetch: f.fetch, sleep: s.sleep })).rejects.toMatchObject({ kind: "server", status: 503 });
    expect(f.calls).toHaveLength(3);
    expect(s.waits).toEqual([500, 1000]);
  });

  it("4xx wird nicht wiederholt: 401/403 → auth, 400/404/422 → client", async () => {
    for (const [status, kind] of [[401, "auth"], [403, "auth"], [400, "client"], [404, "client"], [422, "client"]] as const) {
      const f = fakeFetch({ "GET /v1/thing": { status } });
      await expect(connectorFetch({ ...base, fetch: f.fetch, sleep: noSleep().sleep })).rejects.toMatchObject({ kind, status });
      expect(f.calls).toHaveLength(1);
    }
  });

  it("retries: 0 (nicht idempotente Aufrufe) → genau ein Versuch", async () => {
    const f = fakeFetch({ "POST /v1/thing": { status: 500 } });
    await expect(connectorFetch({ ...base, method: "POST", json: {}, retries: 0, fetch: f.fetch })).rejects.toMatchObject({ kind: "server" });
    expect(f.calls).toHaveLength(1);
  });

  it("Netzfehler wird wiederholt; Zeitüberschreitung → timeout", async () => {
    const f = fakeFetch({ "GET /v1/thing": [new Error("ECONNRESET"), { json: { ok: 2 } }] });
    expect(await connectorFetch({ ...base, fetch: f.fetch, sleep: noSleep().sleep })).toEqual({ ok: 2 });

    const hanging = ((_url: string, init?: RequestInit) =>
      new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))))) as unknown as typeof fetch;
    await expect(connectorFetch({ ...base, fetch: hanging, timeoutMs: 20, retries: 0 })).rejects.toMatchObject({ kind: "timeout" });
  });

  it("kein JSON trotz 200 → invalid_response (ohne Wiederholung)", async () => {
    const f = fakeFetch({ "GET /v1/thing": { text: "<html>Wartung</html>" } });
    await expect(connectorFetch({ ...base, fetch: f.fetch })).rejects.toMatchObject({ kind: "invalid_response" });
    expect(f.calls).toHaveLength(1);
  });
});

describe("Retry-After und Fehlermeldungen", () => {
  it("Sekunden und HTTP-Datum, begrenzt auf 20 s", () => {
    expect(parseRetryAfter("3")).toBe(3000);
    expect(parseRetryAfter("600")).toBe(20_000);
    expect(parseRetryAfter(new Date(1_000_000 + 5000).toUTCString(), 1_000_000)).toBe(5000);
    expect(parseRetryAfter(null)).toBeUndefined();
    expect(parseRetryAfter("bald")).toBeUndefined();
  });

  it("ein Satz mit Lösung je Fehlerart – ohne Inhalte des Anbieters", () => {
    expect(connectorErrorMessage(new ConnectorError("auth", "x", 401))).toBe("Zugang abgelaufen oder widerrufen. Bitte neu verbinden.");
    expect(connectorErrorMessage(new ConnectorError("rate_limit", "x", 429))).toMatch(/automatisch später erneut/);
    expect(connectorErrorMessage(new Error("geheim: token=abc"))).not.toContain("abc");
  });
});
