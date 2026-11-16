import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { DRAFT_MARK, fillLegalPlaceholders, type LegalSlug } from "@/domain/legal";

/**
 * Liest einen Rechtstext aus content/legal/<slug>.md (im Docker-Image über outputFileTracingIncludes enthalten).
 * Kontakt-E-Mail kommt aus LEGAL_CONTACT_EMAIL (zur Laufzeit).
 */
export async function readLegalText(slug: LegalSlug): Promise<{ markdown: string; draft: boolean }> {
  const raw = await readFile(join(process.cwd(), "content", "legal", `${slug}.md`), "utf8");
  return { markdown: fillLegalPlaceholders(raw, { contactEmail: process.env.LEGAL_CONTACT_EMAIL }), draft: raw.includes(DRAFT_MARK) };
}
