import "server-only";
import type { ClientIpInfo } from "@/server/client-ip";
import type { AppConfig } from "@/server/config";
import { pingRedis } from "@/server/redis";
import { createServiceClient } from "@/server/supabase/clients";

export type CheckState = "ok" | "down" | "not_configured";
export type Health = {
  status: "ok" | "degraded" | "down";
  checks: { config: "ok"; database: CheckState; chatwoot: CheckState; redis: CheckState };
  /** Hinweise ohne Störung, z. B. Rate-Limits nur je Instanz (kein Redis im Echtbetrieb) */
  warnings?: string[];
  /** Nur in der Demo: woher die Client-Adresse kommt (ohne die Adresse) – zum Prüfen von TRUSTED_PROXY_HEADER */
  client_ip?: ClientIpInfo;
};

const TIMEOUT_MS = 2000;
const within = <T>(p: PromiseLike<T>, fallback: T): Promise<T> =>
  Promise.race([Promise.resolve(p).catch(() => fallback), new Promise<T>((resolve) => setTimeout(() => resolve(fallback), TIMEOUT_MS))]);

export type HealthDeps = {
  database?: () => Promise<CheckState>;
  chatwoot?: () => Promise<CheckState>;
  redis?: () => Promise<CheckState>;
  clientIp?: ClientIpInfo;
};

async function database(): Promise<CheckState> {
  const { error } = await createServiceClient().from("plans").select("code", { head: true, count: "exact" }).limit(1);
  return error ? "down" : "ok";
}

async function chatwoot(config: AppConfig, doFetch: typeof fetch = fetch): Promise<CheckState> {
  if (!config.chatwoot.baseUrl) return "not_configured";
  // /api liefert bei Chatwoot Version und Status der eigenen Abhängigkeiten – ohne Anmeldung
  const res = await doFetch(`${config.chatwoot.baseUrl}/api`, { signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
  return res.ok ? "ok" : "down";
}

/**
 * Prüft die Abhängigkeiten einzeln und mit kurzer Frist. Ohne Datenbank kann die App nicht arbeiten („down“);
 * fällt die Team-Inbox oder Redis aus, läuft sie eingeschränkt weiter („degraded“: Zustellung wird nachgeholt,
 * Rate-Limits zählen je Instanz).
 */
export async function checkHealth(config: AppConfig, deps: HealthDeps = {}): Promise<Health> {
  const [db, cw, redis] = await Promise.all([
    within((deps.database ?? database)(), "down" as CheckState),
    within((deps.chatwoot ?? (() => chatwoot(config)))(), "down" as CheckState),
    within((deps.redis ?? (() => pingRedis(config)))(), "down" as CheckState),
  ]);
  const status = db !== "ok" ? "down" : cw === "down" || redis === "down" ? "degraded" : "ok";
  const warnings = !config.isDemo && redis === "not_configured" && process.env.NODE_ENV === "production" ? ["rate_limits_per_instance"] : [];
  return {
    status,
    checks: { config: "ok", database: db, chatwoot: cw, redis },
    ...(warnings.length ? { warnings } : {}),
    ...(config.isDemo && deps.clientIp ? { client_ip: deps.clientIp } : {}),
  };
}
