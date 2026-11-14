import type { MetadataRoute } from "next";

/** Nur die öffentlichen Seiten sind für Suchmaschinen gedacht – App und Schnittstellen nicht. */
export default function robots(): MetadataRoute.Robots {
  const base = (process.env.APP_BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
  // Testumgebung: gar nichts für Suchmaschinen
  if (process.env.APP_STAGE === "staging" || process.env.PUBLIC_DEMO === "true") return { rules: [{ userAgent: "*", disallow: "/" }] };
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/api/", "/start", "/gespraeche", "/termine", "/ressourcen", "/kontakte", "/zurueckholen", "/assistentin", "/einstellungen", "/onboarding", "/einladung", "/mitgliedschaft/"] }],
    sitemap: `${base}/sitemap.xml`,
  };
}
