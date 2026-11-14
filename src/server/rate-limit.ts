import "server-only";
import { getConfigResult } from "@/server/config";
import { log } from "@/server/log";
import { getRedis } from "@/server/redis";

/**
 * Rate-Limit (festes Zeitfenster) pro Schlüssel.
 * Mit REDIS_URL zählt ein geteilter Speicher: Die Grenzen gelten über mehrere Instanzen und überleben Neustarts.
 * Ohne Redis – oder wenn Redis gerade nicht antwortet – zählt die Instanz selbst weiter (nie „offen“, nie blockierend).
 */
type Bucket = { count: number; resetAt: number };
const buckets = new Map<string, Bucket>();
const MAX_KEYS = 10_000;

export type RateLimitResult = { ok: true } | { ok: false; retryAfterMs: number };

/** Zähler im Speicher dieser Instanz. */
export function rateLimitMemory(key: string, limit: number, windowMs: number, now = Date.now()): RateLimitResult {
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    if (buckets.size >= MAX_KEYS) {
      for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
      if (buckets.size >= MAX_KEYS) buckets.clear();
    }
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { ok: true };
  }
  if (bucket.count >= limit) return { ok: false, retryAfterMs: bucket.resetAt - now };
  bucket.count += 1;
  return { ok: true };
}

/** Was der Zähler von Redis braucht – in Tests durch einen Fake ersetzbar. */
export type RateLimitStore = { eval(script: string, numKeys: number, ...args: (string | number)[]): Promise<unknown> };

// Erhöhen und Ablauf in einem Schritt (atomar): Rückgabe {Zählerstand, verbleibende Millisekunden}
const SCRIPT = `local n = redis.call('INCR', KEYS[1])
if n == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
local ttl = redis.call('PTTL', KEYS[1])
if ttl < 0 then redis.call('PEXPIRE', KEYS[1], ARGV[1]); ttl = tonumber(ARGV[1]) end
return {n, ttl}`;

export async function rateLimitShared(store: RateLimitStore, key: string, limit: number, windowMs: number): Promise<RateLimitResult> {
  const [count, ttl] = (await store.eval(SCRIPT, 1, `tresen:rl:${key}`, windowMs)) as [number, number];
  return Number(count) > limit ? { ok: false, retryAfterMs: Math.max(Number(ttl), 0) } : { ok: true };
}

let warnedAt = 0;

export async function rateLimit(key: string, limit: number, windowMs: number, store?: RateLimitStore | null): Promise<RateLimitResult> {
  const config = getConfigResult();
  const shared = store === undefined ? (config.ok ? getRedis(config.config) : null) : store;
  if (shared) {
    try {
      return await rateLimitShared(shared, key, limit, windowMs);
    } catch (e) {
      // höchstens einmal je Minute melden; weiterzählen im Speicher dieser Instanz
      if (Date.now() - warnedAt > 60_000) {
        warnedAt = Date.now();
        log.warn("rate_limit.shared_store_unavailable", { error: e instanceof Error ? e : new Error("unbekannt") });
      }
    }
  }
  return rateLimitMemory(key, limit, windowMs);
}

export function resetRateLimits() {
  buckets.clear();
}
