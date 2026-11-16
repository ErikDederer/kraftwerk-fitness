import { clientIpInfo } from "@/server/client-ip";
import { getConfigResult } from "@/server/config";
import { checkHealth } from "@/server/health";

export const dynamic = "force-dynamic";

/**
 * Healthcheck für Docker/Caddy/Monitoring. Meldet je Abhängigkeit nur „ok“, „down“ oder „not_configured“ –
 * keine Konfigurationswerte, keine Fehlerdetails.
 * 200: App kann arbeiten (auch „degraded“, wenn z. B. die Team-Inbox gerade nicht antwortet).
 * 503: nicht konfiguriert oder Datenbank nicht erreichbar.
 */
export async function GET(request: Request) {
  const result = getConfigResult();
  if (!result.ok) {
    return Response.json({ status: "unconfigured", checks: { config: "down" } }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
  // In der Demo zusätzlich: aus welcher Kopfzeile die Client-Adresse stammt (nie die Adresse selbst)
  const health = await checkHealth(result.config, { clientIp: clientIpInfo((name) => request.headers.get(name)) });
  return Response.json(health, { status: health.status === "down" ? 503 : 200, headers: { "Cache-Control": "no-store" } });
}
