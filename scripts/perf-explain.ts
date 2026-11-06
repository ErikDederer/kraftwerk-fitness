/** Ausgabe der Abfragezeiten (lokal, nach `pnpm db:seed --large`): pnpm perf:explain */
import { loadEnvConfig } from "@next/env";
import { explainAppQueries } from "../tests/support/explain";

loadEnvConfig(process.cwd());
const url = process.env.SUPABASE_DB_URL;
if (!url) throw new Error("SUPABASE_DB_URL fehlt");
explainAppQueries(url, "inhaber@studio-nord.test").then((rows) => {
  for (const r of rows) console.log(`${r.ms.toFixed(1).padStart(7)} ms  ${r.name}${r.seqScans.length ? `  ⚠ Seq Scan: ${r.seqScans.join(", ")}` : ""}`);
  if (rows.some((r) => r.ms > 200)) process.exit(1);
});
