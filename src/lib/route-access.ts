import { LANDING_SLUGS } from "@/domain/landing";
import { LEGAL_PATHS } from "@/domain/legal";

// Öffentliche Seiten: Landingpage, Branchen-Unterseiten (inkl. Vorschaubild), Rechtstexte, Sitemap
export const PUBLIC_EXACT = ["/", ...LEGAL_PATHS, "/sitemap.xml", "/robots.txt", ...LANDING_SLUGS.flatMap((s) => [`/${s}`, `/${s}/opengraph-image`])];
export const PUBLIC_PATHS = ["/login", "/mitgliedschaft/", "/api/health", "/api/cron/", "/api/channels/", "/api/mcp", "/api/stripe/", "/api/ical/", "/registrieren", "/einladung", "/zahlung", "/passwort-vergessen", "/passwort/neu", "/auth/bestaetigen"];
/** Bereiche, die eine Anmeldung brauchen: ohne Anmeldung → Login. Alles, was weder öffentlich noch hier steht, ist unbekannt → 404. */
export const PROTECTED_PATHS = ["/start", "/gespraeche", "/termine", "/kontakte", "/zurueckholen", "/assistentin", "/einstellungen", "/ressourcen", "/onboarding", "/api/connect/", "/api/live"];

const under = (path: string, prefix: string) => (prefix.endsWith("/") ? path.startsWith(prefix) : path === prefix || path.startsWith(`${prefix}/`) || path.startsWith(`${prefix}?`));

export type RouteAccess = "public" | "protected" | "unknown";

export function routeAccess(path: string): RouteAccess {
  if (PUBLIC_EXACT.includes(path) || PUBLIC_PATHS.some((p) => path.startsWith(p))) return "public";
  if (PROTECTED_PATHS.some((p) => under(path, p))) return "protected";
  return "unknown";
}
