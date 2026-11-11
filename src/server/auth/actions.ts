"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { safeNextPath } from "@/domain/team";
import { ACTIVE_BUSINESS_COOKIE } from "@/server/auth/context";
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
  if (!(await rateLimit(`login:ip:${ip}`, 20, 15 * 60_000)).ok || !(await rateLimit(`login:email:${email}`, 8, 15 * 60_000)).ok) {
    return { error: "Zu viele Anmeldeversuche. Bitte warte einige Minuten." };
  }

  const db = await createUserClient();
  const { error } = await db.auth.signInWithPassword({ email, password: parsed.data.password });
  // Einheitliche Meldung – verrät nicht, ob das Konto existiert
  if (error) return { error: "Anmeldung fehlgeschlagen. Bitte Zugangsdaten prüfen." };
  const next = safeNextPath(formData.get("next"));
  // Zwei-Faktor-Anmeldung eingerichtet: erst der Code, dann die App
  const { data: level } = await db.auth.mfa.getAuthenticatorAssuranceLevel();
  if (level?.nextLevel === "aal2" && level.currentLevel !== "aal2") {
    redirect(next ? `/login/code?next=${encodeURIComponent(next)}` : "/login/code");
  }
  redirect(next ?? "/start");
}

export async function logout() {
  const db = await createUserClient();
  await db.auth.signOut({ scope: "local" });
  redirect("/login");
}

const businessIdSchema = z.uuid();

/** Wechselt den aktiven Betrieb – nur in Betrieben, zu deren Team die Person gehört (RLS + Prüfung). */
export async function switchBusiness(formData: FormData) {
  const parsed = businessIdSchema.safeParse(formData.get("businessId"));
  if (!parsed.success) return;
  const db = await createUserClient();
  const { data: userData } = await db.auth.getUser();
  if (!userData.user) redirect("/login");
  const { data } = await db
    .from("staff_memberships")
    .select("business_id")
    .eq("user_id", userData.user.id)
    .eq("business_id", parsed.data)
    .maybeSingle();
  if (!data) return;
  (await cookies()).set(ACTIVE_BUSINESS_COOKIE, parsed.data, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 180,
  });
  redirect("/start");
}
