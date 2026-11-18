import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";

// Content-Security-Policy mit Nonce setzt der Proxy je Anfrage (src/proxy.ts, src/lib/csp.ts).

const nextConfig: NextConfig = {
  // Authentifizierte, vollständig dynamische Anwendung: bewusst ohne Cache Components.
  cacheComponents: false,
  // Eigenständiges Server-Bundle für das Docker-Image (deploy/Dockerfile)
  output: "standalone",
  // Rechtstexte liest der Server zur Laufzeit aus content/legal (src/server/legal.ts) – ins Bundle aufnehmen
  outputFileTracingIncludes: { "/*": ["./content/legal/**/*.md"] },
  experimental: {
    // Kontakt-Import (Excel/CSV bis 2 MB) läuft über eine Server-Aktion
    serverActions: { bodySizeLimit: "3mb" },
  },
  poweredByHeader: false,
  devIndicators: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // Alte Pfade (bis Aufgabe 18) leiten auf die neue Navigation weiter; Query-Parameter bleiben erhalten.
  // Bewusst temporär (307): Pfade können sich in der Pilotphase noch ändern, Browser sollen nichts dauerhaft cachen.
  async redirects() {
    return [
      ["/uebersicht", "/start"],
      ["/nachrichten", "/gespraeche"],
      ["/kalender", "/termine"],
      ["/mitgliedschaften", "/kontakte"],
      ["/datenschutz", "/kontakte"],
      ["/kampagnen", "/zurueckholen"],
      ["/wissen", "/assistentin"],
      ["/kanaele", "/einstellungen"],
    ].map(([source, destination]) => ({ source, destination, permanent: false }));
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          // HTTPS erzwingen (nur Production; auf localhost ohne Wirkung). Caddy setzt dieselbe Kopfzeile.
          ...(isDev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" }]),
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), interest-cohort=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
