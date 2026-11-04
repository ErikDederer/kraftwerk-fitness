import { getConfigResult } from "@/server/config";

export const dynamic = "force-dynamic";

/**
 * Healthcheck für Docker/Caddy/Monitoring. Gibt keine Konfigurationswerte oder
 * Fehlerdetails preis – nur, ob die App vollständig konfiguriert ist.
 */
export function GET() {
  const configured = getConfigResult().ok;
  return Response.json(
    { status: configured ? "ok" : "unconfigured" },
    { status: configured ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
