import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import postgres from "postgres";
import type { Database } from "@/lib/database.types";

export type TestDb = SupabaseClient<Database>;

function env(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} fehlt – lokales Supabase starten und scripts/local-env.sh ausführen`);
  return v;
}

export const TEST_PASSWORD = "test-passwort-nur-lokal-123";

export function serviceDb(): TestDb {
  return createClient<Database>(env("NEXT_PUBLIC_SUPABASE_URL"), env("SUPABASE_SECRET_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function anonDb(): TestDb {
  return createClient<Database>(env("NEXT_PUBLIC_SUPABASE_URL"), env("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Client mit echter Nutzersitzung (Rolle authenticated) – RLS greift. */
export async function userDb(email: string, password = TEST_PASSWORD): Promise<TestDb> {
  const db = anonDb();
  const { error } = await db.auth.signInWithPassword({ email, password });
  if (error) throw new Error(`Login ${email}: ${error.message}`);
  return db;
}

export function sql() {
  return postgres(env("SUPABASE_DB_URL"), { max: 4, onnotice: () => {} });
}

export type BusinessFixture = {
  businessId: string;
  ownerEmail: string;
  staffEmail: string;
  ownerId: string;
  staffId: string;
  contactId: string;
  conversationId: string;
  resourceId: string;
  serviceId: string;
};

const createdUsers: string[] = [];
const createdBusinesses: string[] = [];

async function createUser(db: TestDb, email: string): Promise<string> {
  const { data, error } = await db.auth.admin.createUser({ email, password: TEST_PASSWORD, email_confirm: true });
  if (error) throw error;
  createdUsers.push(data.user.id);
  return data.user.id;
}

/** Legt ein vollständig isoliertes Test-Studio mit Inhaber·in und Team-Konto an. */
export async function createBusinessFixture(label: string): Promise<BusinessFixture> {
  const db = serviceDb();
  const suffix = randomUUID().slice(0, 8);
  const { data: business, error } = await db.from("businesses").insert({ name: `Test ${label} ${suffix}` }).select("id").single();
  if (error) throw error;
  createdBusinesses.push(business.id);

  const ownerEmail = `owner-${label}-${suffix}@test.invalid`;
  const staffEmail = `staff-${label}-${suffix}@test.invalid`;
  const ownerId = await createUser(db, ownerEmail);
  const staffId = await createUser(db, staffEmail);
  await db.from("staff_memberships").insert([
    { business_id: business.id, user_id: ownerId, role: "owner", display_name: "Test Inhaber" },
    { business_id: business.id, user_id: staffId, role: "staff", display_name: "Test Team" },
  ]).throwOnError();

  const { data: contact } = await db
    .from("contacts")
    .insert({ business_id: business.id, display_name: `Kontakt ${label}`, source: "website" })
    .select("id")
    .single()
    .throwOnError();
  const { data: conversation } = await db
    .from("conversations")
    .insert({ business_id: business.id, contact_id: contact.id })
    .select("id")
    .single()
    .throwOnError();
  await db.from("messages").insert({ business_id: business.id, conversation_id: conversation.id, role: "customer", body: "Hallo" }).throwOnError();
  await db.from("knowledge_items").insert({ business_id: business.id, key: "pricing", title: "Tarife", content: "Test 10 €" }).throwOnError();
  await db.from("audit_events").insert({ business_id: business.id, actor_type: "system", action: "test.created" }).throwOnError();
  const { data: resource } = await db.from("resources").insert({ business_id: business.id, name: "Test Trainer" }).select("id").single().throwOnError();
  const { data: service } = await db
    .from("services")
    .insert({ business_id: business.id, code: "probetraining", name: "Probetraining", duration_minutes: 30 })
    .select("id")
    .single()
    .throwOnError();

  return {
    businessId: business.id,
    ownerEmail,
    staffEmail,
    ownerId,
    staffId,
    contactId: contact.id,
    conversationId: conversation.id,
    resourceId: resource.id,
    serviceId: service.id,
  };
}

export async function cleanupFixtures() {
  const db = serviceDb();
  if (createdBusinesses.length) await db.from("businesses").delete().in("id", createdBusinesses.splice(0));
  for (const id of createdUsers.splice(0)) await db.auth.admin.deleteUser(id);
}
