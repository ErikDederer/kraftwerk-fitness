"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getConfig } from "@/server/config";
import { rateLimit } from "@/server/rate-limit";
import { createUserClient } from "@/server/supabase/clients";

export type LoginState = { error?: string };

const loginSchema = z.object({
  email: z.email().max(200),
  password: z.string().min(1).max(200),
});

export async function login(_prev: LoginState, formData: FormData): Promise<LoginState> {
  getConfig();
  const parsed = loginSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!parsed.success) return { error: "Bitte E-Mail und Passwort angeben." };

  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  const email = parsed.data.email.toLowerCase();
  if (!rateLimit(`login:ip:${ip}`, 20, 15 * 60_000).ok || !rateLimit(`login:email:${email}`, 8, 15 * 60_000).ok) {
    return { error: "Zu viele Anmeldeversuche. Bitte warte einige Minuten." };
  }

  const db = await createUserClient();
  const { error } = await db.auth.signInWithPassword({ email, password: parsed.data.password });
  // Einheitliche Meldung – verrät nicht, ob das Konto existiert
  if (error) return { error: "Anmeldung fehlgeschlagen. Bitte Zugangsdaten prüfen." };
  redirect("/");
}

export async function logout() {
  const db = await createUserClient();
  await db.auth.signOut({ scope: "local" });
  redirect("/login");
}
