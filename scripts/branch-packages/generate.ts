/**
 * Erzeugt eine Upsert-Migration aus catalog.ts:  pnpm branches:sql <timestamp>_<name>
 * Bestehende Pakete werden aktualisiert, keine werden gelöscht.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { branchPackageSchema } from "../../src/domain/branch-schema";
import { BRANCH_PACKAGES } from "./catalog";

const name = process.argv[2];
if (!name) throw new Error("Bitte Namen der neuen Migration angeben, z. B. pnpm branches:sql 20261201090000_branch_packages_update – bestehende Migrationen nie überschreiben.");
const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;
const json = (v: unknown) => `${lit(JSON.stringify(v))}::jsonb`;

const codes = new Set<string>();
const rows = BRANCH_PACKAGES.map((raw) => {
  const p = branchPackageSchema.parse(raw);
  if (codes.has(p.code)) throw new Error(`Doppelter Code: ${p.code}`);
  codes.add(p.code);
  if (p.booking_model === "lead" && p.lead_fields.length === 0) throw new Error(`${p.code}: Lead-Paket ohne Felder`);
  if (p.booking_model !== "lead" && p.services.length === 0) throw new Error(`${p.code}: keine Leistungen`);
  return `(${[
    lit(p.code),
    lit(p.name),
    lit(p.icon),
    lit(p.group_code),
    lit(p.group_name),
    `array[${p.keywords.map(lit).join(", ")}]::text[]`,
    lit(p.booking_model),
    json(p.vocabulary),
    json(p.questionnaire),
    json(p.services),
    json(p.resources),
    json(p.templates),
    json(p.kpis),
    json(p.lead_fields),
    json(p.suggestions),
    json(p.features),
    p.landing_slug ? lit(p.landing_slug) : "null",
    p.landing ? json(p.landing) : "null",
    String(p.sort),
  ].join(",\n   ")})`;
});

const cols = "code, name, icon, group_code, group_name, keywords, booking_model, vocabulary, questionnaire, services, resources, templates, kpis, lead_fields, suggestions, features, landing_slug, landing, sort";
const updates = cols
  .split(", ")
  .filter((c) => c !== "code")
  .map((c) => `  ${c} = excluded.${c}`)
  .join(",\n");

const sql = `-- Erzeugt mit \`pnpm branches:sql\` aus scripts/branch-packages/catalog.ts – nicht von Hand ändern.
-- ${BRANCH_PACKAGES.length} Branchenpakete (Upsert, nichts wird gelöscht).

insert into public.branch_packages (${cols}) values
${rows.join(",\n")}
on conflict (code) do update set
${updates};
`;

const file = join(process.cwd(), "supabase", "migrations", `${name}.sql`);
writeFileSync(file, sql);
console.log(`${BRANCH_PACKAGES.length} Pakete → ${file}`);
