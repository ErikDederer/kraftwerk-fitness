/**
 * Legt fiktive Demo-Daten im lokalen Supabase an (setzt die Demo-Betriebe zurück).
 * `--large`: zusätzlich Lasttest-Daten (scripts/seed-large.ts).
 * Schutz: Läuft nur gegen lokale URLs, außer SEED_ALLOW_REMOTE=true ist ausdrücklich gesetzt.
 */
import { loadEnvConfig } from "@next/env";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "../src/lib/database.types";
import { applyDemoSeed } from "../src/server/demo/apply-seed";
import { LARGE, seedLarge } from "./seed-large";

loadEnvConfig(process.cwd());

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const secret = process.env.SUPABASE_SECRET_KEY;
const password = process.env.SEED_STAFF_PASSWORD;

if (!url || !secret || !password) {
  console.error("NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY und SEED_STAFF_PASSWORD müssen gesetzt sein.");
  process.exit(1);
}
const isLocal = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?/.test(url);
if (!isLocal && process.env.SEED_ALLOW_REMOTE !== "true") {
  console.error(`Abbruch: ${new URL(url).host} ist nicht lokal. Für ein ausdrücklich gewähltes Demo-Projekt SEED_ALLOW_REMOTE=true setzen.`);
  process.exit(1);
}
if (password.length < 12) {
  console.error("SEED_STAFF_PASSWORD muss mindestens 12 Zeichen haben.");
  process.exit(1);
}

const db = createClient<Database>(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
const large = process.argv.includes("--large");
applyDemoSeed(db, { now: new Date(), staffPassword: password })
  .then(async (r) => {
    console.log(`✔ Demo-Betriebe angelegt (${r.contacts} fiktive Kontakte im Fitness-Demo).`);
    if (!large) return;
    const dbUrl = process.env.SUPABASE_DB_URL;
    if (!dbUrl || !isLocal) throw new Error("--large nur lokal mit SUPABASE_DB_URL.");
    const t = Date.now();
    await seedLarge(dbUrl);
    console.log(`✔ Lasttest-Daten: ${LARGE.contacts} Kontakte, ${LARGE.conversations} Gespräche, 1 Gespräch mit ${LARGE.longThread} Nachrichten (${Date.now() - t} ms).`);
  })
  .catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
