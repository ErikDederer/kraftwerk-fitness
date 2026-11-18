"use server";

import { clientIp } from "@/server/client-ip";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { PRESENTATION_COOKIE } from "@/domain/presentation";
import { safeNextPath } from "@/domain/team";
import { ACTIVE_BUSINESS_COOKIE } from "@/server/auth/context";
import { getConfig } from "@/server/config";
import { rateLimit } from "@/server/rate-limit";
import { loginProblem, membershipKinds } from "@/server/auth/instance";
import { demoOwnerEmail, resetPublicDemoIfDue, secureDemoAccounts } from "@/server/demo/public-demo";
import { createServiceClient, createUserClient } from "@/server/supabase/clients";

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

  const ip = await clientIp();
  const email = parsed.data.email.toLowerCase();
  if (!(await rateLimit(`login:ip:${ip}`, 20, 15 * 60_000)).ok || !(await rateLimit(`login:email:${email}`, 8, 15 * 60_000)).ok) {
    return { error: "Zu viele Anmeldeversuche. Bitte warte einige Minuten." };
  }

  const db = await createUserClient();
  const { error } = await db.auth.signInWithPassword({ email, password: parsed.data.password });
  // Einheitliche Meldung – verrät nicht, ob das Konto existiert
  if (error) return { error: "Anmeldung fehlgeschlagen. Bitte Zugangsdaten prüfen." };
  // Ein Projekt, zwei Instanzen: Demo-Konten nicht im Echtbetrieb, echte Konten nicht in der Demo
  const { data: signedIn } = await db.auth.getUser();
  if (signedIn.user) {
    const problem = loginProblem(getConfig(), email, await membershipKinds(createServiceClient(), signedIn.user.id));
    if (problem) {
      await db.auth.signOut({ scope: "local" });
      return { error: problem };
    }
  }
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

/**
 * Öffentliche Demo: Zugang mit einem Klick. Der Server meldet den fiktiven Demo-Zugang an – ohne Passwort,
 * über einen einmaligen Anmeldelink, den nur der Server sieht. Vorher wird die Demo bei Bedarf zurückgesetzt.
 */
export async function enterDemo(): Promise<void> {
  const config = getConfig();
  if (!config.publicDemo) redirect("/login");
  const ip = await clientIp();
  if (!(await rateLimit(`demo-enter:${ip}`, 20, 10 * 60_000)).ok) redirect("/login?grund=demo-limit");

  const svc = createServiceClient();
  await resetPublicDemoIfDue(svc, config);
  // E-Mail und zweite Faktoren der Demo-Konten vor jedem Zugang prüfen und wiederherstellen
  try {
    await secureDemoAccounts(svc);
  } catch {
    redirect("/login?grund=demo-fehler");
  }
  const { data: link, error } = await svc.auth.admin.generateLink({ type: "magiclink", email: await demoOwnerEmail() });
  const tokenHash = link?.properties?.hashed_token;
  if (error || !tokenHash) redirect("/login?grund=demo-fehler");
  const db = await createUserClient();
  const { error: verifyError } = await db.auth.verifyOtp({ type: "magiclink", token_hash: tokenHash });
  if (verifyError) redirect("/login?grund=demo-fehler");
  (await cookies()).delete(ACTIVE_BUSINESS_COOKIE);
  redirect("/start");
}

/** Präsentationsmodus ein- oder ausschalten (Namen und Kontaktdaten von Kund·innen überall ausblenden). */
export async function setPresentationMode(formData: FormData) {
  const on = formData.get("on") === "1";
  const jar = await cookies();
  if (on) jar.set(PRESENTATION_COOKIE, "1", { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 12 });
  else jar.delete(PRESENTATION_COOKIE);
  redirect(safeNextPath(formData.get("next")) ?? "/start");
}
