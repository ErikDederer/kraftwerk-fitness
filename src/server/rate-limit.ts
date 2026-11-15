import "server-only";
import { getConfigResult } from "@/server/config";
import { log } from "@/server/log";
import { getRedis } from "@/server/redis";

/**
 * Rate-Limit (festes Zeitfenster) pro Schlüssel.
 * Mit REDIS_URL zählt ein geteilter Speicher: Die Grenzen gelten über mehrere Instanzen und überleben Neustarts.
 * Ohne Redis – oder wenn Redis gerade nicht antwortet – zählt die Instanz selbst weiter (nie „offen“, nie blockierend).
 */
type Bucket = { count: number; resetAt: number; limit: number };
/**
 * Je Bereich ein eigener Speicher („login:ip“, „login:email“, „signup:ip“ …): Eine Flut neuer Schlüssel in einem
 * Bereich (z. B. viele IP-Adressen) verdrängt nie die Zähler eines anderen (z. B. je E-Mail-Adresse).
 */
const spaces = new Map<string, Map<string, Bucket>>();
export const MAX_KEYS_PER_SPACE = 5_000;

export type RateLimitResult = { ok: true } | { ok: false; retryAfterMs: number };

export function spaceOf(key: string): string {
  const [first, second] = key.split(":");
  return second === "ip" || second === "email" ? `${first}:${second}` : first;
}

/** Platz schaffen: erst Abgelaufenes, dann die ältesten NICHT gesperrten Zähler, erst zuletzt gesperrte. */
function evict(map: Map<string, Bucket>, now: number) {
  for (const [k, b] of map) if (b.resetAt <= now) map.delete(k);
  const target = Math.floor(MAX_KEYS_PER_SPACE * 0.9);
  if (map.size < MAX_KEYS_PER_SPACE) return;
  for (const [k, b] of map) {
    if (map.size <= target) return;
    if (b.count < b.limit) map.delete(k);
  }
  for (const k of map.keys()) {
    if (map.size <= target) return;
    map.delete(k);
  }
}

/** Zähler im Speicher dieser Instanz. */
export function rateLimitMemory(key: string, limit: number, windowMs: number, now = Date.now()): RateLimitResult {
  const name = spaceOf(key);
  let map = spaces.get(name);
  if (!map) spaces.set(name, (map = new Map()));
  const bucket = map.get(key);
  if (!bucket || bucket.resetAt <= now) {
    if (bucket) map.delete(key); // neu einreihen: Reihenfolge = Alter
    if (map.size >= MAX_KEYS_PER_SPACE) evict(map, now);
    map.set(key, { count: 1, resetAt: now + windowMs, limit });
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
  // Echtbetrieb ohne Redis: Grenzen gelten nur je Instanz und gehen bei Neustart verloren – einmal melden
  if (!shared && !memoryWarned && process.env.NODE_ENV === "production") {
    memoryWarned = true;
    log.warn("rate_limit.memory_only", { reason: "REDIS_URL fehlt – Rate-Limits gelten nur je Instanz" });
  }
  return rateLimitMemory(key, limit, windowMs);
}

let memoryWarned = false;

export function resetRateLimits() {
  spaces.clear();
}
