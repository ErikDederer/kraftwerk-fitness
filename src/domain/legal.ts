/** Rechtstexte: Quelle content/legal/<file>.md, öffentlich unter path. Eine Liste für Seiten, Proxy, Sitemap und Footer. */
export const LEGAL_DOCS = [
  { slug: "impressum", path: "/impressum", title: "Impressum", short: "Impressum" },
  { slug: "datenschutz", path: "/datenschutzerklaerung", title: "Datenschutzerklärung", short: "Datenschutz" },
  { slug: "agb", path: "/agb", title: "Allgemeine Geschäftsbedingungen", short: "AGB" },
  { slug: "avv", path: "/avv", title: "Vertrag zur Auftragsverarbeitung", short: "AVV" },
  { slug: "subprozessoren", path: "/subprozessoren", title: "Unterauftragsverarbeiter", short: "Unterauftragsverarbeiter" },
  { slug: "toms", path: "/toms", title: "Technische und organisatorische Maßnahmen", short: "TOMs" },
] as const;

export type LegalSlug = (typeof LEGAL_DOCS)[number]["slug"];
export const LEGAL_PATHS: string[] = LEGAL_DOCS.map((d) => d.path);
export const legalDoc = (slug: LegalSlug) => LEGAL_DOCS.find((d) => d.slug === slug)!;

/** Entwürfe tragen diesen Vermerk in der ersten Hinweiszeile – solange er drinsteht, nicht indexieren. */
export const DRAFT_MARK = "ENTWURF – rechtlich prüfen";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Setzt bekannte Werte in die Platzhalter ein; Unbekanntes bleibt sichtbar als [PLATZHALTER]. */
export function fillLegalPlaceholders(md: string, values: { contactEmail?: string }): string {
  const email = values.contactEmail?.trim();
  return email && EMAIL_RE.test(email) ? md.replaceAll("[KONTAKT_EMAIL]", `[${email}](mailto:${email})`) : md;
}
