/**
 * Lokaler End-to-End-Test gegen ein echtes Chatwoot CE (scripts/dev-up.sh) und die laufende App.
 * Ablauf: Chatwoot-Account/API-Inbox/Agent-Bot anlegen → Studio „Demo-Studio Nord“ verknüpfen →
 * als Kundin über die öffentliche Inbox-API schreiben → Antwort der Assistenz in Chatwoot prüfen →
 * Übergabe an das Team prüfen (Status „open“).
 *
 *   APP_URL=http://localhost:3005 pnpm tsx scripts/chatwoot-smoke.ts
 *
 * Nur lokal und mit fiktiven Daten. Die App muss im Connected-Modus laufen (APP_MODE=connected).
 */
import { execFileSync } from "node:child_process";
import { loadEnvConfig } from "@next/env";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "../src/lib/database.types";
import { encryptSecret, newToken, parseEncryptionKey } from "../src/server/crypto/secretbox";
import { DEMO_BUSINESS_ID } from "../src/server/demo/seed-data";

loadEnvConfig(process.cwd());
const CHATWOOT = process.env.CHATWOOT_BASE_URL ?? "http://localhost:3100";
const APP_URL = process.env.APP_URL ?? "http://localhost:3005";
const WEBHOOK_HOST = process.env.WEBHOOK_HOST ?? APP_URL.replace("localhost", "host.docker.internal");

function fail(msg: string): never {
  console.error(`✖ ${msg}`);
  process.exit(1);
}

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? fail("Supabase-Env fehlt");
if (!/^http:\/\/(127\.0\.0\.1|localhost)/.test(supabaseUrl)) fail("Nur gegen lokales Supabase");
const key = parseEncryptionKey(process.env.APP_ENCRYPTION_KEY) ?? fail("APP_ENCRYPTION_KEY fehlt (scripts/local-env.sh)");
const db = createClient<Database>(supabaseUrl, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });

const compose = [
  "compose", "--project-name", "tresen-local", "--project-directory", "deploy",
  "-f", "deploy/docker-compose.yml", "-f", "deploy/docker-compose.local.yml",
];

async function json<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) } });
  if (!res.ok) fail(`${init?.method ?? "GET"} ${url} → ${res.status}`);
  return (await res.json()) as T;
}

async function main() {
  const webhook = newToken();
  const out = execFileSync(
    "docker",
    [...compose, "exec", "-T", "-e", "WEBHOOK_URL", "chatwoot-rails", "bundle", "exec", "rails", "runner", "/opt/tresen/local-setup.rb"],
    { env: { ...process.env, WEBHOOK_URL: `${WEBHOOK_HOST}/api/channels/chatwoot/${webhook.token}` }, encoding: "utf8" },
  );
  const setup = JSON.parse(out.trim().split("\n").at(-1)!) as {
    account_id: number;
    inbox_identifier: string;
    bot_token: string;
    bot_secret: string | null;
    team_id: number;
  };
  console.log(`✔ Chatwoot: Account ${setup.account_id}, Team ${setup.team_id}, Bot-Secret ${setup.bot_secret ? "vorhanden" : "keins"}`);

  await db.from("chatwoot_links").delete().eq("business_id", DEMO_BUSINESS_ID);
  await db.from("chatwoot_links").delete().eq("account_id", setup.account_id);
  const { error } = await db.from("chatwoot_links").insert({
    business_id: DEMO_BUSINESS_ID,
    account_id: setup.account_id,
    handoff_team_id: setup.team_id,
    webhook_token_hash: webhook.hash,
    bot_token_ciphertext: encryptSecret(setup.bot_token, key),
    webhook_secret_ciphertext: setup.bot_secret ? encryptSecret(setup.bot_secret, key) : null,
  });
  if (error) fail(`Verknüpfung: ${error.message}`);
  console.log("✔ Studio „Demo-Studio Nord“ verknüpft");

  const base = `${CHATWOOT}/public/api/v1/inboxes/${setup.inbox_identifier}`;
  const contact = await json<{ source_id: string }>(`${base}/contacts`, {
    method: "POST",
    body: JSON.stringify({ name: "Smoke Test (fiktiv)" }),
  });
  const conv = await json<{ id: number }>(`${base}/contacts/${contact.source_id}/conversations`, { method: "POST", body: "{}" });

  type Msg = { id: number; content: string | null; message_type: number; private?: boolean };
  const messages = () => json<Msg[]>(`${base}/contacts/${contact.source_id}/conversations/${conv.id}/messages`);
  const waitFor = async (pred: (m: Msg[]) => boolean, what: string) => {
    for (let i = 0; i < 40; i++) {
      const m = await messages();
      if (pred(m)) return m;
      await new Promise((r) => setTimeout(r, 1500));
    }
    fail(`Zeitüberschreitung: ${what}`);
  };

  await json(`${base}/contacts/${contact.source_id}/conversations/${conv.id}/messages`, {
    method: "POST",
    body: JSON.stringify({ content: "Wann habt ihr am Wochenende geöffnet?" }),
  });
  const afterFirst = await waitFor((m) => m.some((x) => x.message_type === 1), "Antwort der Assistenz");
  const reply = afterFirst.find((x) => x.message_type === 1)!;
  console.log(`✔ Antwort in Chatwoot: „${(reply.content ?? "").slice(0, 90)}…“`);

  await json(`${base}/contacts/${contact.source_id}/conversations/${conv.id}/messages`, {
    method: "POST",
    body: JSON.stringify({ content: "Ich möchte mit einem Mitarbeiter sprechen." }),
  });
  await waitFor((m) => m.filter((x) => x.message_type === 1).length >= 2, "Übergabe-Antwort");
  const { data: mirrored } = await db
    .from("conversations")
    .select("status")
    .eq("business_id", DEMO_BUSINESS_ID)
    .eq("chatwoot_conversation_id", conv.id)
    .single();
  console.log(`✔ Gespräch in der App: ${mirrored?.status}`);
  if (mirrored?.status !== "team_required") fail("Übergabe nicht übernommen");

  for (let i = 0; i < 20; i++) {
    const { data: action } = await db.from("outbound_actions").select("status, last_error").eq("business_id", DEMO_BUSINESS_ID).order("created_at", { ascending: false }).limit(1).single();
    if (action?.status === "done") {
      console.log("✔ Übergabe in Chatwoot ausgeführt (Notiz, Label, Team, Status open)");
      return;
    }
    if (action?.status === "failed") fail(`Übergabe-Aktion fehlgeschlagen: ${action.last_error}`);
    await new Promise((r) => setTimeout(r, 1000));
  }
  fail("Übergabe-Aktion nicht abgeschlossen");
}

main().catch((e: unknown) => fail(e instanceof Error ? e.message : String(e)));
