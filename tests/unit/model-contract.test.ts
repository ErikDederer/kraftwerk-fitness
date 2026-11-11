import { describe, expect, it } from "vitest";
import type { ModelMessage } from "@/assistant/types";
import { modelUsageCostEur, totalTokens } from "@/domain/pricing";
import { createAnthropicModel } from "@/server/assistant/anthropic-model";
import { getModelAdapter, resolveProvider } from "@/server/assistant/engine";
import { createOpenAiModel } from "@/server/assistant/openai-model";
import { parseConfig } from "@/server/config";
import { fakeFetch, fixture } from "../support/fixtures";

/**
 * Aufgabe 42 – Vertragstests der Modelladapter gegen Beispielantworten im Format der offiziellen API-Doku
 * (tests/fixtures/anthropic, tests/fixtures/openai). Kein Netz, keine echten Schlüssel.
 */

const ctx = { today: "2026-11-11" as never, nowLabel: "", state: {}, availableTools: [], resourceNames: [] };
const tools = [{ name: "get_info", description: "Info", parameters: { type: "object", properties: { topic: { type: "string" } }, required: ["topic"], additionalProperties: false } }];
const messages: ModelMessage[] = [
  { role: "system", content: "Du bist Tresa. Regeln des Betriebs (stabil)." },
  { role: "system", content: "Aktuelles Datum/Uhrzeit: Mittwoch, 11. November 2026, 10:15" },
  { role: "system", content: "Bisheriger Verlauf (Zusammenfassung): - Kundin fragte nach Preisen" },
  { role: "user", content: "Wann habt ihr geöffnet?" },
];
const signal = () => new AbortController().signal;

describe("Anthropic (Messages API)", () => {
  const model = (f: typeof fetch) => createAnthropicModel({ apiKey: "sk-ant-test-nicht-echt", model: "claude-haiku-5-5", timeoutMs: 2000, fetch: f });

  it("Prompt-Caching: nur die stabile erste Systemnachricht trägt die Cache-Marke – Uhrzeit und Zusammenfassung stehen danach", async () => {
    const f = fakeFetch({ "POST /v1/messages": { json: fixture("anthropic", "message-tool-use") } });
    const r = await model(f.fetch).complete({ messages, tools, context: ctx, signal: signal() });
    const body = JSON.parse(f.calls[0].body!);
    expect(body.system).toEqual([
      { type: "text", text: "Du bist Tresa. Regeln des Betriebs (stabil).", cache_control: { type: "ephemeral" } },
      { type: "text", text: "Aktuelles Datum/Uhrzeit: Mittwoch, 11. November 2026, 10:15" },
      { type: "text", text: "Bisheriger Verlauf (Zusammenfassung): - Kundin fragte nach Preisen" },
    ]);
    // Werkzeuge stehen im Präfix vor dem System und sind damit Teil des Caches; nichts Veränderliches in den Definitionen
    expect(body.tools.map((t: { name: string }) => t.name)).toEqual(["get_info"]);
    expect(JSON.stringify(body.tools)).not.toMatch(/2026|10:15/);
    expect(body.model).toBe("claude-haiku-5-5");
    expect(body.tool_choice).toEqual({ type: "auto", disable_parallel_tool_use: true });
    expect(body).not.toHaveProperty("temperature");
    // Es wird genau der übergebene Schlüssel gesendet (SDK 1.x: als Bearer) – nichts aus der Umgebung
    expect(f.calls[0].headers.authorization).toBe("Bearer sk-ant-test-nicht-echt");
    expect(f.calls[0].headers["anthropic-version"]).toBeTruthy();

    expect(r).toMatchObject({ type: "tool_calls", calls: [{ id: "toolu_01A09q90qw90lq917835lq9", name: "get_info", arguments: '{"topic":"opening_hours"}' }] });
    // erster Aufruf schreibt den Cache
    expect(r.usage).toEqual({ inputTokens: 42, outputTokens: 61, cacheReadTokens: 0, cacheWriteTokens: 1840 });
  });

  it("Folgeaufruf liest aus dem Cache; Ablehnung → leerer Text (Engine übergibt an das Team)", async () => {
    const cached = fakeFetch({ "POST /v1/messages": { json: fixture("anthropic", "message-text-cached") } });
    const r = await model(cached.fetch).complete({ messages, tools, context: ctx, signal: signal() });
    expect(r).toMatchObject({ type: "text", text: "Wir haben Mo–Fr von 9 bis 18 Uhr geöffnet." });
    expect(r.usage).toEqual({ inputTokens: 118, outputTokens: 24, cacheReadTokens: 1840, cacheWriteTokens: 0 });

    const refused = fakeFetch({ "POST /v1/messages": { json: fixture("anthropic", "message-refusal") } });
    expect(await model(refused.fetch).complete({ messages, tools, context: ctx, signal: signal() })).toMatchObject({ type: "text", text: "" });
  });

  it("Rate-Limit und Überlastung: ein weiterer Versuch, dann Fehler – die Engine übergibt an das Team", async () => {
    const recovered = fakeFetch({
      "POST /v1/messages": [{ status: 429, json: fixture("anthropic", "error-rate-limit"), headers: { "retry-after": "0" } }, { json: fixture("anthropic", "message-text-cached") }],
    });
    expect(await model(recovered.fetch).complete({ messages, tools, context: ctx, signal: signal() })).toMatchObject({ type: "text" });
    expect(recovered.calls).toHaveLength(2);

    const down = fakeFetch({ "POST /v1/messages": { status: 529, json: fixture("anthropic", "error-overloaded"), headers: { "retry-after": "0" } } });
    await expect(model(down.fetch).complete({ messages, tools, context: ctx, signal: signal() })).rejects.toThrow();
    expect(down.calls).toHaveLength(2);

    const unauthorized = fakeFetch({ "POST /v1/messages": { status: 401, json: { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } } } });
    await expect(model(unauthorized.fetch).complete({ messages, tools, context: ctx, signal: signal() })).rejects.toThrow();
    expect(unauthorized.calls).toHaveLength(1);
  });

  it("Abbruch (Zeitlimit der Engine) beendet den Aufruf", async () => {
    const hanging = ((_u: string, init?: RequestInit) => new Promise((_res, rej) => init?.signal?.addEventListener("abort", () => rej(new DOMException("aborted", "AbortError"))))) as unknown as typeof fetch;
    const controller = new AbortController();
    const pending = model(hanging).complete({ messages, tools, context: ctx, signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toThrow();
  });

  it("Zusammenfassung: ohne Werkzeuge, genug Raum trotz aktivem Denken; abgeschnitten → leer", async () => {
    const f = fakeFetch({ "POST /v1/messages": { json: fixture("anthropic", "message-text-cached") } });
    const r = await model(f.fetch).summarize!({ instructions: "Fasse zusammen.", input: "Kund·in: Hallo", signal: signal() });
    const body = JSON.parse(f.calls[0].body!);
    expect(body).not.toHaveProperty("tools");
    expect(body).not.toHaveProperty("tool_choice");
    expect(body.max_tokens).toBeGreaterThanOrEqual(2000);
    expect(r.text).toContain("geöffnet");

    const cut = fakeFetch({ "POST /v1/messages": { json: { ...fixture<Record<string, unknown>>("anthropic", "message-text-cached"), stop_reason: "max_tokens" } } });
    expect((await model(cut.fetch).summarize!({ instructions: "x", input: "y", signal: signal() })).text).toBe("");
  });
});

describe("OpenAI (Chat Completions)", () => {
  const model = (f: typeof fetch) => createOpenAiModel({ apiKey: "sk-test-nicht-echt", model: "gpt-4.1-mini", timeoutMs: 2000, fetch: f });

  it("Werkzeugaufruf; Cache-Treffer werden getrennt von der vollen Eingabe ausgewiesen", async () => {
    const first = fakeFetch({ "POST /v1/chat/completions": { json: fixture("openai", "chat-completion-tool-call") } });
    const r = await model(first.fetch).complete({ messages, tools, context: ctx, signal: signal() });
    expect(r).toMatchObject({ type: "tool_calls", calls: [{ id: "call_abc123", name: "get_info", arguments: '{"topic":"opening_hours"}' }] });
    expect(r.usage).toEqual({ inputTokens: 1900, outputTokens: 17, cacheReadTokens: 0 });
    const body = JSON.parse(first.calls[0].body!);
    expect(body.store).toBe(false);
    expect(body.parallel_tool_calls).toBe(false);

    const second = fakeFetch({ "POST /v1/chat/completions": { json: fixture("openai", "chat-completion-text-cached") } });
    const t = await model(second.fetch).complete({ messages, tools, context: ctx, signal: signal() });
    expect(t).toMatchObject({ type: "text", text: "Wir haben Mo–Fr von 9 bis 18 Uhr geöffnet." });
    expect(t.usage).toEqual({ inputTokens: 168, outputTokens: 21, cacheReadTokens: 1792 });
  });

  it("Rate-Limit: ein weiterer Versuch, dann Fehler; 401 ohne Wiederholung", async () => {
    const down = fakeFetch({ "POST /v1/chat/completions": { status: 429, json: fixture("openai", "error-rate-limit"), headers: { "retry-after": "0" } } });
    await expect(model(down.fetch).complete({ messages, tools, context: ctx, signal: signal() })).rejects.toThrow();
    expect(down.calls).toHaveLength(2);
    const unauthorized = fakeFetch({ "POST /v1/chat/completions": { status: 401, json: { error: { message: "Incorrect API key provided", type: "invalid_request_error", code: "invalid_api_key" } } } });
    await expect(model(unauthorized.fetch).complete({ messages, tools, context: ctx, signal: signal() })).rejects.toThrow();
    expect(unauthorized.calls).toHaveLength(1);
  });
});

describe("Kosten je Aufruf", () => {
  const prices = { inputPerMTok: 1, outputPerMTok: 5, cacheReadPerMTok: 0.1, cacheWritePerMTok: 1.25 };
  it("Ein- und Ausgabe, Cache-Lesen und -Schreiben mit eigenen Sätzen", () => {
    expect(modelUsageCostEur({ inputTokens: 1_000_000, outputTokens: 0 }, prices)).toBe(1);
    expect(modelUsageCostEur({ inputTokens: 0, outputTokens: 200_000 }, prices)).toBe(1);
    expect(modelUsageCostEur({ inputTokens: 118, outputTokens: 24, cacheReadTokens: 1840, cacheWriteTokens: 0 }, prices)).toBe(0.000422);
    // derselbe Aufruf ohne Cache wäre teurer
    expect(modelUsageCostEur({ inputTokens: 1958, outputTokens: 24 }, prices)).toBeGreaterThan(0.000422);
    expect(totalTokens({ inputTokens: 118, outputTokens: 24, cacheReadTokens: 1840 })).toBe(1982);
  });
  it("ohne eigene Cache-Sätze gilt vorsichtig der Eingabepreis; ohne Preise 0", () => {
    expect(modelUsageCostEur({ inputTokens: 0, outputTokens: 0, cacheReadTokens: 1_000_000 }, { inputPerMTok: 2, outputPerMTok: 10 })).toBe(2);
    expect(modelUsageCostEur({ inputTokens: 5, outputTokens: 5 }, undefined)).toBe(0);
  });
});

describe("Modellwahl je Betrieb", () => {
  const base = {
    APP_MODE: "connected",
    APP_BASE_URL: "https://app.example.test",
    NEXT_PUBLIC_SUPABASE_URL: "https://db.example.test",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_xxxxxxxxxxxxxxxxxxxx",
    SUPABASE_SECRET_KEY: "sb_secret_xxxxxxxxxxxxxxxxxxxxxxxx",
    ASSISTANT_PROVIDER: "anthropic",
    ANTHROPIC_API_KEY: "sk-ant-test-nicht-echt",
    ANTHROPIC_PROCESSING_TERMS_CONFIRMED: "true",
  };
  const cfg = (extra: Record<string, string> = {}) => {
    const r = parseConfig({ ...base, ...extra }, "production");
    if (!r.ok) throw new Error(r.problems.join("; "));
    return r.config;
  };

  it("nur vollständig freigegebene Anbieter stehen zur Wahl", () => {
    expect(cfg().assistant.available).toEqual(["anthropic"]);
    // OpenAI-Schlüssel ohne bestätigte Bedingungen bzw. ohne erlaubtes Modell → nicht freigegeben
    expect(cfg({ OPENAI_API_KEY: "sk-test-nicht-echt", OPENAI_MODEL: "gpt-4.1-mini" }).assistant.available).toEqual(["anthropic"]);
    expect(cfg({ OPENAI_API_KEY: "sk-test-nicht-echt", OPENAI_MODEL: "irgendwas", OPENAI_PROCESSING_TERMS_CONFIRMED: "true" }).assistant.available).toEqual(["anthropic"]);
    expect(cfg({ OPENAI_API_KEY: "sk-test-nicht-echt", OPENAI_MODEL: "gpt-4.1-mini", OPENAI_PROCESSING_TERMS_CONFIRMED: "true" }).assistant.available).toEqual(["anthropic", "openai"]);
  });

  it("Wunsch des Betriebs gilt nur für freigegebene Anbieter – sonst der Standard", () => {
    const one = cfg();
    expect(resolveProvider(one, "openai")).toBe("anthropic");
    expect(resolveProvider(one, null)).toBe("anthropic");
    expect(resolveProvider(one, "irgendwer")).toBe("anthropic");
    const both = cfg({ OPENAI_API_KEY: "sk-test-nicht-echt", OPENAI_MODEL: "gpt-4.1-mini", OPENAI_PROCESSING_TERMS_CONFIRMED: "true" });
    expect(resolveProvider(both, "openai")).toBe("openai");
    expect(getModelAdapter(both, "openai").name).toBe("openai:gpt-4.1-mini");
    expect(getModelAdapter(both, null).name).toBe("anthropic:claude-haiku-5-5");
  });

  it("Preise je Anbieter kommen aus der Konfiguration; ohne Angabe keine erfundenen Werte", () => {
    expect(cfg().costs.model).toEqual({});
    const priced = cfg({ ANTHROPIC_PRICE_INPUT_EUR_PER_MTOK: "0.1", ANTHROPIC_PRICE_OUTPUT_EUR_PER_MTOK: "0.5", ANTHROPIC_PRICE_CACHE_READ_EUR_PER_MTOK: "0.01" });
    expect(priced.costs.model?.anthropic).toEqual({ inputPerMTok: 0.1, outputPerMTok: 0.5, cacheReadPerMTok: 0.01, cacheWritePerMTok: undefined });
  });
});
