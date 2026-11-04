import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";

// Der Browser spricht ausschließlich mit diesem Server (Supabase wird nur
// serverseitig angesprochen), daher genügt connect-src 'self'.
// TODO (Production): nonce-basierte script-src statt 'unsafe-inline'.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

const nextConfig: NextConfig = {
  // Authentifizierte, vollständig dynamische Anwendung: bewusst ohne Cache Components.
  cacheComponents: false,
  // Eigenständiges Server-Bundle für das Docker-Image (deploy/Dockerfile)
  output: "standalone",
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
          { key: "Content-Security-Policy", value: csp },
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
