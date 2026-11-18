import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { LANDING_SLUGS } from "@/domain/landing";
import { LEGAL_PATHS } from "@/domain/legal";
import { buildCsp, newNonce } from "@/lib/csp";

// Öffentliche Seiten: Landingpage, Branchen-Unterseiten (inkl. Vorschaubild), Rechtstexte, Sitemap
const PUBLIC_EXACT = ["/", ...LEGAL_PATHS, "/sitemap.xml", "/robots.txt", ...LANDING_SLUGS.flatMap((s) => [`/${s}`, `/${s}/opengraph-image`])];
const PUBLIC_PATHS = ["/login", "/mitgliedschaft/", "/api/health", "/api/cron/", "/api/channels/", "/api/mcp", "/api/stripe/", "/api/ical/", "/registrieren", "/einladung", "/zahlung", "/passwort-vergessen", "/passwort/neu", "/auth/bestaetigen"];

const COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
};

/**
 * Aktualisiert die Supabase-Session und leitet nicht angemeldete Personen zum Login.
 * Die eigentliche Autorisierung erfolgt zusätzlich serverseitig in jeder Seite/Aktion
 * (der Proxy ist nur eine erste Schranke).
 */
export async function proxy(request: NextRequest) {
  // CSP mit frischem Nonce je Anfrage: Next.js liest ihn aus der Kopfzeile und versieht seine Skripte damit
  const nonce = newNonce();
  const csp = buildCsp(nonce, { dev: process.env.NODE_ENV === "development", turnstile: Boolean(process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY) });
  const forward = () => {
    // nach request.cookies.set enthält request.headers bereits die aufgefrischten Cookies
    const headers = new Headers(request.headers);
    headers.set("x-nonce", nonce);
    headers.set("content-security-policy", csp);
    const res = NextResponse.next({ request: { headers } });
    res.headers.set("Content-Security-Policy", csp);
    return res;
  };

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  // Ohne Konfiguration zeigen die Seiten selbst eine sichere Fehlerseite.
  if (!url || !key) return forward();

  let response = forward();
  const supabase = createServerClient(url, key, {
    cookieOptions: COOKIE_OPTIONS,
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (toSet) => {
        for (const { name, value } of toSet) request.cookies.set(name, value);
        response = forward();
        for (const { name, value, options } of toSet) {
          response.cookies.set(name, value, { ...options, ...COOKIE_OPTIONS });
        }
      },
    },
  });

  const { data } = await supabase.auth.getClaims();
  const path = request.nextUrl.pathname;
  const isPublic = PUBLIC_EXACT.includes(path) || PUBLIC_PATHS.some((p) => path.startsWith(p));
  if (!data?.claims && !isPublic) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/login";
    loginUrl.search = "";
    const redirect = NextResponse.redirect(loginUrl);
    redirect.headers.set("Content-Security-Policy", csp);
    return redirect;
  }
  // Öffentliche Demo und Testumgebung gehören nicht in Suchmaschinen
  if (process.env.PUBLIC_DEMO === "true" || process.env.APP_STAGE === "staging") response.headers.set("X-Robots-Tag", "noindex, nofollow");
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
