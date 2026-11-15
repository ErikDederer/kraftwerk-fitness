import { afterEach, describe, expect, it } from "vitest";
import { parseConfig } from "@/server/config";
import { checkHealth } from "@/server/health";
import { log, safeFields, scrub, setErrorReporter, setLogSink } from "@/server/log";
import { createSentryReporter, parseDsn } from "@/server/sentry";
import { testConfig } from "../support/engine";
import { fakeFetch } from "../support/fixtures";

afterEach(() => {
  setLogSink();
  setErrorReporter(null);
});

describe("Logs ohne personenbezogene Daten", () => {
  it("eine JSON-Zeile je Ereignis mit Zeit, Stufe und technischen Feldern", () => {
    const lines: string[] = [];
    setLogSink((line) => lines.push(line));
    log.info("scheduler.tick", { jobs: 9, ok: true, businessId: "3f0c2a1e-1111-4222-8333-444455556666" });
    expect(lines).toHaveLength(1);
    const entry = JSON.parse(lines[0]);
    expect(entry).toMatchObject({ level: "info", event: "scheduler.tick", jobs: 9, ok: true });
    expect(entry.ts).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("Namen, Telefonnummern, E-Mail-Adressen, Nachrichtentexte und Schlüssel erscheinen nie", () => {
    const lines: string[] = [];
    setLogSink((line) => lines.push(line));
    log.error("chatwoot.processing_failed", {
      customer_name: "Emma Hartmann",
      phone: "+49 170 1234567",
      email: "emma@example.test",
      message_body: "Ich habe Rückenschmerzen",
      api_token: "sk_live_abcdefghijklmnopqrstuvwxyz0123456789",
      reason: "Zustellung an +49 170 1234567 (emma@example.test) fehlgeschlagen",
      error: new Error("duplicate key for emma@example.test, Telefon +4917012345678, Schlüssel abcdefghijklmnopqrstuvwxyz0123456789ABCD"),
      attempt: 3,
    });
    const line = lines[0];
    for (const secret of ["Emma", "Hartmann", "170 1234567", "4917012345678", "emma@example.test", "Rückenschmerzen", "sk_live", "abcdefghijklmnopqrstuvwxyz0123456789"]) {
      expect(line, secret).not.toContain(secret);
    }
    const entry = JSON.parse(line);
    expect(entry).toMatchObject({ attempt: 3, error_type: "Error", reason: "Zustellung an [nummer] ([email]) fehlgeschlagen" });
    expect(entry.error_detail).toBe("duplicate key for [email], Telefon [nummer], Schlüssel [schlüssel]");
    expect(Object.keys(entry).sort()).toEqual(["attempt", "error_detail", "error_type", "event", "level", "reason", "ts"]);
  });

  it("lange Texte werden gekürzt; verbotene Feldnamen fallen weg", () => {
    expect(scrub("x".repeat(31) + " " + "y ".repeat(300)).length).toBe(200);
    expect(safeFields({ text: "geheim", content: "geheim", password: "geheim", count: 2, flag: false, nothing: null, missing: undefined })).toEqual({ count: 2, flag: false, nothing: null });
  });
});

describe("Sentry (optional, ohne SDK)", () => {
  const DSN = "https://publickey123@o1.ingest.sentry.example/4242";
  it("DSN → Envelope-Adresse; Ungültiges wird abgelehnt", () => {
    expect(parseDsn(DSN)).toEqual({ key: "publickey123", url: "https://o1.ingest.sentry.example/api/4242/envelope/" });
    expect(parseDsn("https://o1.ingest.sentry.example/4242")).toBeNull();
    expect(parseDsn("kein dsn")).toBeNull();
    expect(createSentryReporter("kein dsn")).toBeNull();
  });

  it("Fehler aus dem Logger gehen bereinigt als Envelope raus – ohne Nutzer, Anfrage oder Inhalte", async () => {
    const f = fakeFetch({ "POST https://o1.ingest.sentry.example/api/4242/envelope/": { status: 200, json: {} } });
    setLogSink(() => undefined);
    setErrorReporter(createSentryReporter(DSN, { fetch: f.fetch, environment: "staging" }));
    log.error("scheduler.job_failed", { job: "outbox", customer_name: "Emma Hartmann", error: new TypeError("fetch failed for emma@example.test") });
    await new Promise((r) => setTimeout(r, 10));
    expect(f.calls).toHaveLength(1);
    const req = f.calls[0];
    expect(req.headers["x-sentry-auth"]).toBe("Sentry sentry_version=7, sentry_client=tresen/1.0, sentry_key=publickey123");
    expect(req.headers["content-type"]).toBe("application/x-sentry-envelope");
    const [header, item, payload] = req.body!.trim().split("\n").map((l) => JSON.parse(l));
    expect(header.event_id).toMatch(/^[0-9a-f]{32}$/);
    expect(item).toEqual({ type: "event" });
    expect(payload).toMatchObject({ level: "error", platform: "node", environment: "staging", message: "scheduler.job_failed", tags: { job: "outbox" }, exception: { values: [{ type: "TypeError", value: "fetch failed for [email]" }] } });
    expect(req.body).not.toContain("Emma");
    expect(req.body).not.toContain("emma@example.test");
    expect(payload.user).toBeUndefined();
    expect(payload.request).toBeUndefined();
  });

  it("Warnungen und Infos werden nicht gemeldet; ein kaputter Melder stört nie", () => {
    let reported = 0;
    setLogSink(() => undefined);
    setErrorReporter(() => {
      reported += 1;
      throw new Error("sentry down");
    });
    log.info("x");
    log.warn("y");
    expect(reported).toBe(0);
    expect(() => log.error("z")).not.toThrow();
    expect(reported).toBe(1);
  });
});

describe("Healthcheck mit Abhängigkeiten", () => {
  const config = testConfig();
  const ok = async () => "ok" as const;
  const down = async () => "down" as const;
  const off = async () => "not_configured" as const;

  it("alles da → ok; nicht eingerichtete Teile zählen nicht als Störung", async () => {
    expect(await checkHealth(config, { database: ok, chatwoot: ok, redis: ok })).toEqual({ status: "ok", checks: { config: "ok", database: "ok", chatwoot: "ok", redis: "ok" } });
    expect((await checkHealth(config, { database: ok, chatwoot: off, redis: off })).status).toBe("ok");
  });

  it("Team-Inbox oder Redis weg → eingeschränkt, einzeln benannt", async () => {
    expect(await checkHealth(config, { database: ok, chatwoot: down, redis: ok })).toMatchObject({ status: "degraded", checks: { chatwoot: "down", redis: "ok" } });
    expect(await checkHealth(config, { database: ok, chatwoot: ok, redis: down })).toMatchObject({ status: "degraded", checks: { redis: "down" } });
  });

  it("Datenbank weg, Fehler oder zu langsam → down, ohne Details", async () => {
    expect((await checkHealth(config, { database: down, chatwoot: ok, redis: ok })).status).toBe("down");
    const thrown = await checkHealth(config, { database: async () => { throw new Error("password authentication failed for user postgres"); }, chatwoot: ok, redis: ok });
    expect(thrown).toEqual({ status: "down", checks: { config: "ok", database: "down", chatwoot: "ok", redis: "ok" } });
    expect(JSON.stringify(thrown)).not.toContain("password");
    const slow = await checkHealth(config, { database: ok, chatwoot: () => new Promise(() => undefined), redis: ok });
    expect(slow).toMatchObject({ status: "degraded", checks: { chatwoot: "down" } });
  }, 10_000);
});

describe("Konfiguration", () => {
  const base = {
    APP_MODE: "demo",
    APP_BASE_URL: "http://localhost:3000",
    NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_xxxxxxxxxxxxxxxxxxxx",
    SUPABASE_SECRET_KEY: "sb_secret_xxxxxxxxxxxxxxxxxxxxxxxxxx",
  };
  it("REDIS_URL und SENTRY_DSN sind optional, werden aber geprüft", () => {
    const fine = parseConfig({ ...base, REDIS_URL: "redis://:pw@redis:6379/3", SENTRY_DSN: "https://key@o1.ingest.sentry.example/1" }, "development");
    expect(fine.ok && fine.config.redisUrl).toBe("redis://:pw@redis:6379/3");
    expect(parseConfig({ ...base, REDIS_URL: "http://redis" }, "development").ok).toBe(false);
    expect(parseConfig({ ...base, SENTRY_DSN: "https://sentry.example/1" }, "development").ok).toBe(false);
  });
});

describe("Testumgebung (Staging)", () => {
  const base = {
    APP_MODE: "demo",
    NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_xxxxxxxxxxxxxxxxxxxx",
    SUPABASE_SECRET_KEY: "sb_secret_xxxxxxxxxxxxxxxxxxxxxxxxxx",
  };
  it("Standard ist der echte Betrieb; Staging braucht eine erkennbare Test-Adresse", () => {
    const prod = parseConfig({ ...base, APP_BASE_URL: "https://app.tresen.example" }, "development");
    expect(prod.ok && prod.config.isStaging).toBe(false);
    const staging = parseConfig({ ...base, APP_BASE_URL: "https://staging.tresen.example", APP_STAGE: "staging" }, "development");
    expect(staging.ok && staging.config.isStaging).toBe(true);
    expect(parseConfig({ ...base, APP_BASE_URL: "https://app.tresen.example", APP_STAGE: "staging" }, "development").ok).toBe(false);
    expect(parseConfig({ ...base, APP_BASE_URL: "http://localhost:3000", APP_STAGE: "staging" }, "development").ok).toBe(true);
  });
  it("Live-Zahlungsschlüssel werden in der Testumgebung abgelehnt", () => {
    const env = { ...base, APP_BASE_URL: "https://staging.tresen.example", APP_STAGE: "staging" };
    expect(parseConfig({ ...env, STRIPE_SECRET_KEY: "rk_live_" + "x".repeat(24) }, "development").ok).toBe(false);
    expect(parseConfig({ ...env, STRIPE_SECRET_KEY: "rk_test_" + "x".repeat(24) }, "development").ok).toBe(true);
  });
});

describe("Öffentliche Demo", () => {
  const base = {
    APP_BASE_URL: "http://localhost:3000",
    NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_xxxxxxxxxxxxxxxxxxxx",
    SUPABASE_SECRET_KEY: "sb_secret_xxxxxxxxxxxxxxxxxxxxxxxxxx",
  };
  it("nur zusammen mit dem Demo-Modus; Standard ist aus", async () => {
    const { publicDemoBlock, PUBLIC_DEMO_BLOCKED } = await import("@/server/demo/public-demo");
    const off = parseConfig({ ...base, APP_MODE: "demo" }, "development");
    expect(off.ok && off.config.publicDemo).toBeUndefined();
    expect(off.ok && publicDemoBlock(off.config)).toBeNull();
    const on = parseConfig({ ...base, APP_MODE: "demo", PUBLIC_DEMO: "true", SEED_STAFF_PASSWORD: "ein-langes-demo-passwort" }, "development");
    expect(on.ok && on.config.publicDemo).toEqual({ staffPassword: "ein-langes-demo-passwort" });
    expect(on.ok && publicDemoBlock(on.config)).toEqual({ ok: false, error: PUBLIC_DEMO_BLOCKED });
    expect(parseConfig({ ...base, APP_MODE: "connected", PUBLIC_DEMO: "true" }, "development").ok).toBe(false);
  });
});

describe("Branchensoftware im Verzeichnis", () => {
  it("vorbereitete Anbieter erscheinen nur in ihrer Branche und sind nie verbindbar", async () => {
    const { businessConnectors } = await import("@/server/connectors/registry");
    const keys = (branch: string, model: "slot" | "stay" | "lead") => businessConnectors(branch, model).map((c) => c.key);
    expect(keys("hotel", "stay")).toEqual(expect.arrayContaining(["beds24", "apaleo"]));
    expect(keys("restaurant", "slot")).toEqual(expect.arrayContaining(["resmio", "quandoo"]));
    expect(keys("friseur", "slot")).toContain("shore");
    expect(keys("fitness", "slot")).not.toEqual(expect.arrayContaining(["shore", "beds24", "resmio"]));
    expect(keys("handwerk", "lead")).not.toEqual(expect.arrayContaining(["shore", "beds24", "resmio", "google_calendar"]));
    const config = { ...testConfig(), isDemo: false, encryptionKey: "x" } as never;
    for (const c of businessConnectors("hotel", "stay").filter((x) => x.category === "software")) expect(c.ready(config)).toBe(false);
    // breites Verzeichnis: bekannte Systeme je Branche, jeder Schlüssel genau einmal, kein Adapter ohne Umsetzung
    const { BRANCH_SOFTWARE } = await import("@/server/branch-software/catalog");
    const { branchSoftwareAdapter, BranchSoftwareNotAvailable } = await import("@/server/branch-software/adapter");
    expect(BRANCH_SOFTWARE.length).toBeGreaterThanOrEqual(20);
    expect(new Set(BRANCH_SOFTWARE.map((b) => b.key)).size).toBe(BRANCH_SOFTWARE.length);
    expect(keys("friseur", "slot")).toEqual(expect.arrayContaining(["shore", "treatwell", "planity", "phorest", "fresha"]));
    expect(keys("hotel", "stay")).toEqual(expect.arrayContaining(["mews", "cloudbeds"]));
    expect(keys("fitness", "slot")).toEqual(expect.arrayContaining(["magicline", "mindbody", "eversports"]));
    expect(keys("handwerk", "lead")).toContain("hero");
    expect(() => branchSoftwareAdapter("shore")).toThrow(BranchSoftwareNotAvailable);
  });
});
