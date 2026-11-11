import { beforeEach, describe, expect, it } from "vitest";
import { setLogSink } from "@/server/log";
import { rateLimit, rateLimitMemory, rateLimitShared, resetRateLimits, type RateLimitStore } from "@/server/rate-limit";

/** Redis-Ersatz mit derselben Semantik wie das Skript: INCR, Ablauf beim ersten Treffer, verbleibende Zeit. */
function fakeRedis(clock: { now: number }): RateLimitStore & { keys: Map<string, { n: number; expires: number }> } {
  const keys = new Map<string, { n: number; expires: number }>();
  return {
    keys,
    async eval(_script, _numKeys, key, windowMs) {
      const k = String(key);
      const entry = keys.get(k);
      if (!entry || entry.expires <= clock.now) keys.set(k, { n: 1, expires: clock.now + Number(windowMs) });
      else entry.n += 1;
      const e = keys.get(k)!;
      return [e.n, e.expires - clock.now];
    },
  };
}

beforeEach(() => {
  resetRateLimits();
  setLogSink(() => undefined);
});

describe("Rate-Limit mit geteiltem Speicher", () => {
  it("zählt über mehrere Instanzen und übersteht Neustarts", async () => {
    const clock = { now: 1_000 };
    const redis = fakeRedis(clock);
    // Instanz A verbraucht zwei von drei Versuchen
    expect((await rateLimit("login:email:x", 3, 60_000, redis)).ok).toBe(true);
    expect((await rateLimit("login:email:x", 3, 60_000, redis)).ok).toBe(true);
    // „Neustart“: der Speicher der Instanz ist leer – der geteilte Zähler nicht
    resetRateLimits();
    expect((await rateLimit("login:email:x", 3, 60_000, redis)).ok).toBe(true);
    const blocked = await rateLimit("login:email:x", 3, 60_000, redis);
    expect(blocked).toEqual({ ok: false, retryAfterMs: 60_000 });
    // andere Schlüssel sind unabhängig; Schlüssel tragen ein eigenes Präfix
    expect((await rateLimit("login:email:y", 3, 60_000, redis)).ok).toBe(true);
    expect([...redis.keys.keys()]).toEqual(["tresen:rl:login:email:x", "tresen:rl:login:email:y"]);
  });

  it("nach Ablauf des Fensters ist wieder frei", async () => {
    const clock = { now: 0 };
    const redis = fakeRedis(clock);
    await rateLimitShared(redis, "k", 1, 1_000);
    expect((await rateLimitShared(redis, "k", 1, 1_000)).ok).toBe(false);
    clock.now = 1_001;
    expect((await rateLimitShared(redis, "k", 1, 1_000)).ok).toBe(true);
  });

  it("Redis fällt aus: Es wird weiter begrenzt (Speicher der Instanz), nichts hängt, nichts ist offen", async () => {
    const broken: RateLimitStore = {
      async eval() {
        throw new Error("Connection is closed.");
      },
    };
    expect((await rateLimit("signup:ip:1", 2, 60_000, broken)).ok).toBe(true);
    expect((await rateLimit("signup:ip:1", 2, 60_000, broken)).ok).toBe(true);
    expect((await rateLimit("signup:ip:1", 2, 60_000, broken)).ok).toBe(false);
  });

  it("ohne Redis: Zähler je Instanz", async () => {
    expect((await rateLimit("a", 1, 60_000, null)).ok).toBe(true);
    expect((await rateLimit("a", 1, 60_000, null)).ok).toBe(false);
    expect(rateLimitMemory("b", 1, 1_000, 0).ok).toBe(true);
    expect(rateLimitMemory("b", 1, 1_000, 500)).toEqual({ ok: false, retryAfterMs: 500 });
    expect(rateLimitMemory("b", 1, 1_000, 1_000).ok).toBe(true);
  });
});
