import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PROTECTED_PATHS, routeAccess } from "@/lib/route-access";

describe("routeAccess (Proxy)", () => {
  it("unbekannte Pfade sind unbekannt (→ 404), nicht geschützt (→ Login)", () => {
    for (const p of ["/gibt-es-nicht", "/foo/bar", "/startseite", "/einstellungen-alt", "/api/gibt-es-nicht", "/.env"]) expect(routeAccess(p), p).toBe("unknown");
  });

  it("App-Bereiche und ihre Unterseiten sind geschützt", () => {
    for (const p of ["/start", "/gespraeche", "/gespraeche/123", "/einstellungen", "/termine/neu", "/onboarding", "/api/live", "/api/live/data", "/api/connect/google_calendar/callback"]) expect(routeAccess(p), p).toBe("protected");
  });

  it("öffentliche Seiten bleiben öffentlich", () => {
    for (const p of ["/", "/impressum", "/agb", "/avv", "/subprozessoren", "/toms", "/datenschutzerklaerung", "/hotel", "/login", "/login/code", "/registrieren", "/api/health", "/passwort-vergessen", "/auth/bestaetigen"]) expect(routeAccess(p), p).toBe("public");
  });

  it("jeder Bereich der App (src/app/(app)) ist geschützt – neue Bereiche fallen sonst auf 404 statt Login", () => {
    const dirs = readdirSync(join(process.cwd(), "src/app/(app)"), { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => `/${d.name}`);
    expect(dirs.length).toBeGreaterThan(5);
    for (const d of dirs) expect(PROTECTED_PATHS, d).toContain(d);
  });
});
