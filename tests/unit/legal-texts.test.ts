import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { faqFor } from "@/domain/landing";
import { DRAFT_MARK, fillLegalPlaceholders, LEGAL_DOCS, LEGAL_PATHS } from "@/domain/legal";
import { Markdown, parseMarkdown } from "@/lib/markdown";
import { readLegalText } from "@/server/legal";

const html = (source: string) => renderToStaticMarkup(createElement(Markdown, { source }));
const file = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");

describe("Markdown-Leser für Rechtstexte", () => {
  it("erkennt Überschriften, Absätze, Listen, Tabellen und Hinweise", () => {
    const blocks = parseMarkdown("# Titel\n\nZeile eins\nZeile zwei\n\n- a\n- b\n\n1. x\n2. y\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n> Achtung");
    expect(blocks.map((b) => b.kind)).toEqual(["h", "p", "ul", "ol", "table", "note"]);
    expect(blocks[1]).toEqual({ kind: "p", text: "Zeile eins Zeile zwei" });
    expect(blocks[4]).toEqual({ kind: "table", head: ["A", "B"], rows: [["1", "2"]] });
  });

  it("gibt HTML im Text nie als HTML aus und lässt nur sichere Linkziele zu", () => {
    const out = html('<script>alert(1)</script> [böse](javascript:alert(1)) [auch](//evil.example) [ok](/agb) [mail](mailto:a@b.de) [extern](https://example.com) **fett**');
    expect(out).not.toContain("<script>");
    expect(out).toContain("&lt;script&gt;");
    expect(out).not.toContain("javascript:");
    expect(out).not.toContain('href="//evil');
    expect(out).toContain('href="/agb"');
    expect(out).toContain('href="mailto:a@b.de"');
    expect(out).toMatch(/<a href="https:\/\/example.com"[^>]*target="_blank" rel="noopener noreferrer"/);
    expect(out).toContain("<strong>fett</strong>");
  });

  it("setzt die Kontakt-E-Mail ein, nur wenn sie gültig ist", () => {
    expect(fillLegalPlaceholders("E-Mail: [KONTAKT_EMAIL]", { contactEmail: "recht@tresen.example" })).toBe("E-Mail: [recht@tresen.example](mailto:recht@tresen.example)");
    expect(fillLegalPlaceholders("E-Mail: [KONTAKT_EMAIL]", { contactEmail: "kein mail" })).toBe("E-Mail: [KONTAKT_EMAIL]");
    expect(fillLegalPlaceholders("E-Mail: [KONTAKT_EMAIL]", {})).toBe("E-Mail: [KONTAKT_EMAIL]");
  });
});

describe("content/legal", () => {
  it("alle sechs Texte sind da, als Entwurf markiert und haben Platzhalter statt erfundener Firmendaten", async () => {
    expect(LEGAL_DOCS.map((d) => d.slug).sort()).toEqual(["agb", "avv", "datenschutz", "impressum", "subprozessoren", "toms"]);
    for (const d of LEGAL_DOCS) {
      const { markdown, draft } = await readLegalText(d.slug);
      expect(draft, d.slug).toBe(true);
      expect(markdown.split("\n").slice(0, 4).join("\n"), d.slug).toContain(DRAFT_MARK);
      expect(parseMarkdown(markdown)[0], d.slug).toMatchObject({ kind: "h", level: 1 });
      expect(markdown, d.slug).toMatch(/\[FIRMA\]|\[DATUM\]/);
      // interne Verweise zeigen nur auf vorhandene Rechtsseiten
      for (const [, href] of markdown.matchAll(/\]\((\/[^)]*)\)/g)) expect(LEGAL_PATHS, `${d.slug} → ${href}`).toContain(href);
    }
  });

  it("Impressum hat [FIRMA] und [ADRESSE]; AGB nur für Unternehmer", async () => {
    const imp = (await readLegalText("impressum")).markdown;
    expect(imp).toContain("[FIRMA]");
    expect(imp).toContain("[ADRESSE]");
    expect((await readLegalText("agb")).markdown).toContain("ausschließlich an Unternehmer im Sinne von § 14 BGB");
  });

  it("Unterauftragsverarbeiter: alle Anbieter mit Ort und Übermittlungsgrundlage", async () => {
    const table = parseMarkdown((await readLegalText("subprozessoren")).markdown).find((b) => b.kind === "table");
    expect(table?.kind).toBe("table");
    if (table?.kind !== "table") return;
    expect(table.head).toEqual(["Anbieter", "Zweck", "Ort der Verarbeitung", "Grundlage der Übermittlung"]);
    for (const name of ["Supabase", "Render", "Hetzner", "Cloudflare", "Anthropic", "OpenAI", "Meta", "Stripe", "[E-MAIL-DIENST]"]) {
      const row = table.rows.find((r) => r[0].includes(name));
      expect(row, name).toBeDefined();
      expect(row![2].length, `${name}: Ort`).toBeGreaterThan(2);
      expect(row![3].length, `${name}: Grundlage`).toBeGreaterThan(2);
    }
    for (const r of table.rows.filter((r) => /USA/.test(r[0]) || /USA/.test(r[2]))) expect(r[3], r[0]).toMatch(/Standardvertragsklauseln/);
  });

  it("die Rechtstexte landen im Standalone-Bundle", () => {
    expect(file("next.config.ts")).toMatch(/outputFileTracingIncludes:\s*\{\s*"\/\*":\s*\["\.\/content\/legal\/\*\*\/\*\.md"\]/);
  });
});

describe("Texte auf der Website", () => {
  it("kein „Hosting in Deutschland“ und kein „Sie erfindet nichts“ mehr", () => {
    for (const rel of ["src/app/page.tsx", "src/domain/landing.ts", "src/components/marketing/site-chrome.tsx"]) {
      const s = file(rel);
      expect(s, rel).not.toContain("Hosting in Deutschland");
      expect(s, rel).not.toContain("erfindet nichts");
      expect(s, rel).toContain("Daten in der EU (Frankfurt) gespeichert");
    }
    expect(file("src/app/page.tsx")).toContain("Sie antwortet nur mit dem, was du hinterlegt hast, und übergibt, wenn sie unsicher ist.");
  });

  it("FAQ nennt KI-Anbieter und Meta mit EU-Standardvertragsklauseln", () => {
    const faq = faqFor({ customer_plural: "Kund·innen", booking_plural: "Termine" });
    const entry = faq.find((f) => /KI-Anbieter/.test(f.q));
    expect(entry).toBeDefined();
    expect(entry!.a).toMatch(/Anthropic/);
    expect(entry!.a).toMatch(/OpenAI/);
    expect(entry!.a).toMatch(/Meta/);
    expect(entry!.a).toMatch(/EU-Standardvertragsklauseln/);
  });
});
