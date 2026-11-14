import "server-only";
import Redis from "ioredis";
import type { AppConfig } from "@/server/config";

let client: Redis | null = null;
let clientUrl: string | undefined;

/**
 * Geteilter Redis-Client (optional). Schlägt Redis fehl, wartet keine Anfrage: Befehle brechen sofort ab
 * (keine Warteschlange), der Aufrufer entscheidet über den Ersatz.
 */
export function getRedis(config: Pick<AppConfig, "redisUrl">): Redis | null {
  if (!config.redisUrl) return null;
  if (client && clientUrl === config.redisUrl) return client;
  client?.disconnect();
  clientUrl = config.redisUrl;
  client = new Redis(config.redisUrl, {
    lazyConnect: false,
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    connectTimeout: 1500,
    commandTimeout: 1000,
    retryStrategy: (times) => Math.min(times * 500, 10_000),
  });
  // Verbindungsfehler meldet der Healthcheck; hier nur verhindern, dass ein „error“-Ereignis den Prozess beendet
  client.on("error", () => undefined);
  return client;
}

export async function pingRedis(config: Pick<AppConfig, "redisUrl">): Promise<"ok" | "down" | "not_configured"> {
  const redis = getRedis(config);
  if (!redis) return "not_configured";
  try {
    return (await redis.ping()) === "PONG" ? "ok" : "down";
  } catch {
    return "down";
  }
}
