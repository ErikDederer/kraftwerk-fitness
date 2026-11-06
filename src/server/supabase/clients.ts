import "server-only";
import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import type { Database } from "@/lib/database.types";
import { getConfig } from "@/server/config";

export type Db = SupabaseClient<Database>;

/**
 * Cookie-Optionen: Der Browser greift nie direkt auf Supabase zu, daher können
 * die Session-Cookies httpOnly sein (kein Zugriff per JavaScript).
 */
export const SESSION_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
};

/** Client im Kontext der angemeldeten Person – RLS greift. */
export async function createUserClient(): Promise<Db> {
  const { supabase } = getConfig();
  const cookieStore = await cookies();
  return createServerClient<Database>(supabase.url, supabase.publishableKey, {
    cookieOptions: SESSION_COOKIE_OPTIONS,
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (toSet) => {
        try {
          for (const { name, value, options } of toSet) {
            cookieStore.set(name, value, { ...options, ...SESSION_COOKIE_OPTIONS });
          }
        } catch {
          // In Server Components nicht setzbar – der Proxy aktualisiert die Session.
        }
      },
    },
  });
}

let serviceClient: Db | undefined;

/**
 * Service-Client: UMGEHT RLS. Nur für Abläufe ohne Nutzersitzung (eingehende
 * Kanal-Nachrichten, Hintergrundjobs) oder nach expliziter Rechteprüfung.
 * Jede Abfrage muss auf eine vertrauenswürdig ermittelte business_id begrenzt sein.
 */
export function createServiceClient(): Db {
  if (!serviceClient) {
    const { supabase } = getConfig();
    serviceClient = createClient<Database>(supabase.url, supabase.secretKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
  }
  return serviceClient;
}
