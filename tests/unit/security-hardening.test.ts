import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { buildCsp } from "@/lib/csp";
import { clientIpFrom } from "@/server/client-ip";
import { decryptSecret, encryptSecret } from "@/server/crypto/secretbox";
import { checkHealth } from "@/server/health";
import { testConfig } from "../support/engine";

const headers = (h: Record<string, string>) => (name: string) => h[name] ?? null;

describe("clientIp: nur die Kopfzeile des eigenen Proxys", () => {
  it("x-forwarded-for: der letzte Eintrag – vom Browser vorangestellte Werte zählen nicht", () => {
    expect(clientIpFrom(headers({ "x-forwarded-for": "6.6.6.6, 203.0.113.7" }))).toBe("203.0.113.7");
    expect(clientIpFrom(headers({ "x-forwarded-for": "203.0.113.7" }))).toBe("203.0.113.7");
    expect(clientIpFrom(headers({ "x-forwarded-for": "2001:DB8::1" }))).toBe("2001:db8::1");
  });
  it("cf-connecting-ip / true-client-ip / x-real-ip: nur der eingestellte Header", () => {
    const h = headers({ "x-forwarded-for": "6.6.6.6", "cf-connecting-ip": "198.51.100.4", "x-real-ip": "192.0.2.9" });
    expect(clientIpFrom(h, "cf-connecting-ip")).toBe("198.51.100.4");
    expect(clientIpFrom(h, "x-real-ip")).toBe("192.0.2.9");
    expect(clientIpFrom(h, "true-client-ip")).toBe("unbekannt");
  });
  it("Unsinn wird nicht zum Schlüssel", () => {
    expect(clientIpFrom(headers({ "x-forwarded-for": "<script>, login:email:x" }))).toBe("unbekannt");
    expect(clientIpFrom(headers({}))).toBe("unbekannt");
  });
});

describe("CSP mit Nonce", () => {
  it("Skripte nur mit Nonce, kein 'unsafe-inline' für Skripte; Produktion ohne 'unsafe-eval'", () => {
    const csp = buildCsp("abc123", { dev: false });
    const script = csp.split("; ").find((d) => d.startsWith("script-src"))!;
    expect(script).toBe("script-src 'self' 'nonce-abc123' 'strict-dynamic'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("upgrade-insecure-requests");
    expect(csp).toContain("frame-src 'none'");
    expect(buildCsp("n", { dev: true })).toContain("'unsafe-eval'");
    expect(buildCsp("n", { dev: false, turnstile: true })).toContain("frame-src https://challenges.cloudflare.com");
  });
});

describe("secretbox: Tag immer 16 Byte", () => {
  it("verschlüsseln und entschlüsseln; gekürzter oder veränderter Tag wird abgelehnt", () => {
    const key = randomBytes(32);
    const box = encryptSecret("geheim", key);
    expect(decryptSecret(box, key)).toBe("geheim");
    const [v, iv, tag, data] = box.split(":");
    expect(Buffer.from(tag, "base64url")).toHaveLength(16);
    const short = Buffer.from(tag, "base64url").subarray(0, 4).toString("base64url");
    expect(() => decryptSecret([v, iv, short, data].join(":"), key)).toThrow("Ungültiges Format");
    const flipped = Buffer.from(tag, "base64url");
    flipped[0] ^= 1;
    expect(() => decryptSecret([v, iv, flipped.toString("base64url"), data].join(":"), key)).toThrow();
  });
});

describe("Healthcheck: Hinweis ohne Redis im Echtbetrieb", () => {
  it("Echtbetrieb ohne Redis → Hinweis, Status bleibt ok; Demo ohne Hinweis", async () => {
    const before = process.env.NODE_ENV;
    (process.env as Record<string, string>).NODE_ENV = "production";
    try {
      const ok = async () => "ok" as const;
      const off = async () => "not_configured" as const;
      const prod = await checkHealth({ ...testConfig(), isDemo: false }, { database: ok, chatwoot: ok, redis: off });
      expect(prod).toMatchObject({ status: "ok", warnings: ["rate_limits_per_instance"] });
      expect((await checkHealth({ ...testConfig(), isDemo: true }, { database: ok, chatwoot: ok, redis: off })).warnings).toBeUndefined();
      expect((await checkHealth({ ...testConfig(), isDemo: false }, { database: ok, chatwoot: ok, redis: ok })).warnings).toBeUndefined();
    } finally {
      (process.env as Record<string, string>).NODE_ENV = before!;
    }
  });
});

describe("Turnstile: Prüfung auf dem Server", () => {
  it("gültig, ungültig, falsche Aktion, fehlend, nicht erreichbar – Secret und IP nur im Formular an Cloudflare", async () => {
    const { verifyTurnstile, SITEVERIFY_URL } = await import("@/server/turnstile");
    const { fakeFetch } = await import("../support/fixtures");
    const ok = fakeFetch({ [`POST ${SITEVERIFY_URL}`]: { json: { success: true, action: "signup", hostname: "app.example", "error-codes": [] } } });
    expect(await verifyTurnstile("tok", { secret: "0x4AAAAAAAtestsecret", ip: "203.0.113.7", expectedAction: "signup", fetch: ok.fetch })).toEqual({ ok: true });
    const form = new URLSearchParams(ok.calls[0].body ?? "");
    expect(Object.fromEntries(form)).toEqual({ secret: "0x4AAAAAAAtestsecret", response: "tok", remoteip: "203.0.113.7" });
    expect(ok.calls[0].url).toBe(SITEVERIFY_URL);

    const bad = fakeFetch({ [`POST ${SITEVERIFY_URL}`]: { json: { success: false, "error-codes": ["invalid-input-response"] } } });
    expect(await verifyTurnstile("tok", { secret: "0x4AAAAAAAtestsecret", fetch: bad.fetch })).toEqual({ ok: false, reason: "invalid" });
    const wrong = fakeFetch({ [`POST ${SITEVERIFY_URL}`]: { json: { success: true, action: "login" } } });
    expect(await verifyTurnstile("tok", { secret: "0x4AAAAAAAtestsecret", expectedAction: "signup", fetch: wrong.fetch })).toEqual({ ok: false, reason: "action" });
    const none = fakeFetch({});
    expect(await verifyTurnstile("", { secret: "0x4AAAAAAAtestsecret", fetch: none.fetch })).toEqual({ ok: false, reason: "missing" });
    expect(none.calls).toHaveLength(0);
    const down = fakeFetch({ [`POST ${SITEVERIFY_URL}`]: [{ status: 503, json: {} }, { status: 503, json: {} }] });
    expect(await verifyTurnstile("tok", { secret: "0x4AAAAAAAtestsecret", fetch: down.fetch })).toEqual({ ok: false, reason: "unreachable" });
  });

  it("Konfiguration: Site-Key und Secret nur zusammen", async () => {
    const { parseConfig } = await import("@/server/config");
    const base = { APP_MODE: "demo", APP_BASE_URL: "http://localhost:3000", NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_xxxxxxxxxxxxxxxxxxxx", SUPABASE_SECRET_KEY: "sb_secret_xxxxxxxxxxxxxxxxxxxxxxxxxx" };
    expect(parseConfig({ ...base, NEXT_PUBLIC_TURNSTILE_SITE_KEY: "0x4AAAAAAAsitekey" }, "development").ok).toBe(false);
    const both = parseConfig({ ...base, NEXT_PUBLIC_TURNSTILE_SITE_KEY: "0x4AAAAAAAsitekey", TURNSTILE_SECRET_KEY: "0x4AAAAAAAsecretkey" }, "development");
    expect(both.ok && both.config.turnstile).toEqual({ siteKey: "0x4AAAAAAAsitekey", secretKey: "0x4AAAAAAAsecretkey" });
  });
});
