"use server";

import { publicDemoBlock } from "@/server/demo/public-demo";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { ACTIVE_BUSINESS_COOKIE, AuthorizationError, getSessionUser, requireStaff } from "@/server/auth/context";
import { getConfig, type AppConfig } from "@/server/config";
import { rateLimit } from "@/server/rate-limit";
import { createServiceClient, createUserClient } from "@/server/supabase/clients";
import { INVITE_TOKEN_RE } from "@/domain/team";
import type { ActionResult } from "./inbox";

const inviteSchema = z.object({
  email: z.email({ error: "Bitte gib eine gültige E-Mail-Adresse an." }).max(200),
  role: z.enum(["staff", "admin"]),
});

export type InviteResult = { link: string; emailed: boolean };

function inviteLink(config: AppConfig, token: string) {
  return `${config.baseUrl}/einladung?token=${token}`;
}

/**
 * Versand per E-Mail über Supabase Auth: neue Personen bekommen die Einladungs-Mail, bestehende Konten
 * einen Anmeldelink – beide führen zur Einladungsseite. Im Demo-Modus wird nichts verschickt.
 */
async function sendInviteMail(config: AppConfig, email: string, link: string): Promise<boolean> {
  if (config.isDemo) return false;
  const svc = createServiceClient();
  const invited = await svc.auth.admin.inviteUserByEmail(email, { redirectTo: link });
  if (!invited.error) return true;
  const anon = createClient(config.supabase.url, config.supabase.publishableKey, { auth: { persistSession: false } });
  const otp = await anon.auth.signInWithOtp({ email, options: { shouldCreateUser: false, emailRedirectTo: link } });
  return !otp.error;
}

/** Teammitglied einladen (Inhaber·in/Admin). Der Link wird zusätzlich angezeigt, falls die E-Mail nicht ankommt. */
export async function inviteMember(input: z.input<typeof inviteSchema>): Promise<ActionResult<InviteResult>> {
  // In der öffentlichen Demo gesperrt (wirkt nach außen, verändert Konten oder nimmt echte Daten auf)
  const demoBlock = publicDemoBlock();
  if (demoBlock) return demoBlock;
  try {
    const ctx = await requireStaff(["owner", "admin"]);
    const parsed = inviteSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Bitte Eingaben prüfen." };
    if (!(await rateLimit(`invite:${ctx.userId}`, 20, 60 * 60_000)).ok) return { ok: false, error: "Zu viele Einladungen. Bitte später erneut versuchen." };
    const email = parsed.data.email.toLowerCase();
    const { data, error } = await ctx.db.rpc("staff_invite_member", { p_business_id: ctx.businessId, p_email: email, p_role: parsed.data.role });
    if (error || !data?.[0]) {
      return { ok: false, error: error?.code === "23505" ? "Diese Person ist schon in deinem Team." : "Einladung nicht möglich." };
    }
    const link = inviteLink(ctx.config, data[0].token);
    const emailed = await sendInviteMail(ctx.config, email, link).catch(() => false);
    revalidatePath("/einstellungen");
    return { ok: true, data: { link, emailed } };
  } catch (e) {
    return { ok: false, error: e instanceof AuthorizationError ? e.message : "Einladung nicht möglich." };
  }
}

export async function revokeInvitation(id: string): Promise<ActionResult> {
  // In der öffentlichen Demo gesperrt (wirkt nach außen, verändert Konten oder nimmt echte Daten auf)
  const demoBlock = publicDemoBlock();
  if (demoBlock) return demoBlock;
  try {
    const ctx = await requireStaff(["owner", "admin"]);
    if (!z.uuid().safeParse(id).success) return { ok: false, error: "Ungültige Einladung." };
    const { error } = await ctx.db.rpc("staff_revoke_invitation", { p_invitation_id: id });
    if (error) return { ok: false, error: "Einladung nicht gefunden." };
    revalidatePath("/einstellungen");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof AuthorizationError ? e.message : "Aktion fehlgeschlagen." };
  }
}

export async function removeMember(userId: string): Promise<ActionResult> {
  // In der öffentlichen Demo gesperrt (wirkt nach außen, verändert Konten oder nimmt echte Daten auf)
  const demoBlock = publicDemoBlock();
  if (demoBlock) return demoBlock;
  try {
    const ctx = await requireStaff(["owner", "admin"]);
    if (!z.uuid().safeParse(userId).success) return { ok: false, error: "Ungültig." };
    const { error } = await ctx.db.rpc("staff_remove_member", { p_business_id: ctx.businessId, p_user_id: userId });
    if (error) return { ok: false, error: error.code === "42501" ? (error.message || "Nicht erlaubt.") : "Entfernen nicht möglich." };
    revalidatePath("/einstellungen");
    revalidatePath("/gespraeche");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof AuthorizationError ? e.message : "Aktion fehlgeschlagen." };
  }
}

export type AcceptState = { error?: string; needsLogin?: boolean };

const acceptSchema = z.object({
  token: z.string().regex(INVITE_TOKEN_RE),
  displayName: z.string().trim().min(2, { error: "Bitte gib deinen Namen an." }).max(80),
  password: z.string().max(200).optional(),
});

async function joinAndGo(token: string, displayName: string): Promise<AcceptState> {
  const db = await createUserClient();
  const { data: businessId, error } = await db.rpc("accept_staff_invitation", { p_token: token, p_display_name: displayName });
  if (error || !businessId) {
    return { error: error?.code === "42501" ? "Diese Einladung gilt für eine andere E-Mail-Adresse. Bitte melde dich mit der eingeladenen Adresse an." : "Die Einladung ist nicht mehr gültig." };
  }
  (await cookies()).set(ACTIVE_BUSINESS_COOKIE, businessId, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/" });
  redirect("/start");
}

/**
 * Einladung annehmen. Angemeldet: direkt beitreten. Ohne Konto: Passwort festlegen – das Token beweist,
 * dass die Person die Einladungs-E-Mail erhalten hat. Bestehende Konten melden sich erst an.
 */
export async function acceptInvitation(_prev: AcceptState, formData: FormData): Promise<AcceptState> {
  // In der öffentlichen Demo gesperrt (wirkt nach außen, verändert Konten oder nimmt echte Daten auf)
  const demoBlock = publicDemoBlock();
  if (demoBlock) return demoBlock;
  getConfig();
  const parsed = acceptSchema.safeParse({
    token: formData.get("token"),
    displayName: formData.get("displayName"),
    password: formData.get("password") ?? undefined,
  });
  if (!parsed.success) return { error: parsed.error.issues.find((i) => i.path[0] !== "token")?.message ?? "Die Einladung ist ungültig." };
  const { token, displayName, password } = parsed.data;
  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  if (!(await rateLimit(`invite-accept:${ip}`, 10, 15 * 60_000)).ok) return { error: "Zu viele Versuche. Bitte warte einige Minuten." };

  if (await getSessionUser()) return joinAndGo(token, displayName);

  if (!password || password.length < 12) return { error: "Das Passwort braucht mindestens 12 Zeichen." };
  const svc = createServiceClient();
  const { data: rows } = await svc.rpc("staff_invitation_account", { p_token: token });
  const account = rows?.[0];
  if (!account) return { error: "Die Einladung ist nicht mehr gültig." };
  if (account.user_id && account.has_signed_in) return { error: "Für diese E-Mail gibt es schon ein Konto. Bitte melde dich an.", needsLogin: true };
  const res = account.user_id
    ? await svc.auth.admin.updateUserById(account.user_id, { password, email_confirm: true })
    : await svc.auth.admin.createUser({ email: account.email, password, email_confirm: true });
  if (res.error) return { error: "Konto konnte nicht angelegt werden. Bitte versuch es erneut." };

  const db = await createUserClient();
  const login = await db.auth.signInWithPassword({ email: account.email, password });
  if (login.error) return { error: "Anmeldung fehlgeschlagen. Bitte versuch es erneut." };
  return joinAndGo(token, displayName);
}
