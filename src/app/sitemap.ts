import type { MetadataRoute } from "next";
import { LANDING_SLUGS } from "@/domain/landing";
import { LEGAL_PATHS } from "@/domain/legal";

/** Öffentliche Seiten für Suchmaschinen: Startseite, Branchen-Unterseiten, Registrierung, Rechtstexte. */
export default function sitemap(): MetadataRoute.Sitemap {
  const base = (process.env.APP_BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
  return [
    { url: `${base}/`, changeFrequency: "weekly", priority: 1 },
    ...LANDING_SLUGS.map((slug) => ({ url: `${base}/${slug}`, changeFrequency: "weekly" as const, priority: 0.8 })),
    { url: `${base}/registrieren`, changeFrequency: "monthly", priority: 0.6 },
    ...LEGAL_PATHS.map((p) => ({ url: `${base}${p}`, changeFrequency: "yearly" as const, priority: 0.2 })),
  ];
}
