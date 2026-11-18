"use server";

import { createClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { cancelBusinessDeletion, DeletionError, requestBusinessDeletion } from "@/server/account/business-deletion";
import { AuthorizationError, requireStaff } from "@/server/auth/context";
import { DEMO_EMAIL } from "@/server/auth/instance";
import { clientIp } from "@/server/client-ip";
import { getConfig } from "@/server/config";
import { publicDemoBlock } from "@/server/demo/public-demo";
import { log } from "@/server/log";
import { rateLimit } from "@/server/rate-limit";
import { createServiceClient, createUserClient } from "@/server/supabase/clients";

export type AccountState = { error?: string; ok?: string };

const WRONG_PASSWORD = "Das aktuelle Passwort stimmt nicht.";

/**
 * Prüft das aktuelle Passwort mit einem eigenen, flüchtigen Client – die Sitzung im Browser bleibt unberührt.
 * Die dabei entstandene Prüf-Sitzung wird sofort wieder beendet.
 */
async function currentPasswordOk(email: string, password: string): Promise<boolean> {
  const { supabase } = getConfig();
  const probe = createClient(supabase.url, supabase.publishableKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await probe.auth.signInWithPassword({ email, password });
  if (error) return false;
  await probe.auth.signOut({ scope: "local" });
  return true;
}

async function guard(kind: string): Promise<{ error: string } | { userId: string; email: string }> {
  const demo = publicDemoBlock();
  if (demo) return { error: demo.error };
  const db = await createUserClient();
  const { data } = await db.auth.getUser();
  if (!data.user?.email) return { error: "Bitte melde dich an." };
  const ip = await clientIp();
  if (!(await rateLimit(`account:${kind}:${data.user.id}`, 5, 15 * 60_000)).ok || !(await rateLimit(`account:${kind}:ip:${ip}`, 20, 15 * 60_000)).ok) {
    return { error: "Zu viele Versuche. Bitte warte einige Minuten." };
  }
  return { userId: data.user.id, email: data.user.email };
}

const passwordSchema = z
  .object({
    current: z.string().min(1, { error: "Bitte das aktuelle Passwort angeben." }).max(200),
    password: z.string().min(12, { error: "Das neue Passwort braucht mindestens 12 Zeichen." }).max(200, { error: "Das Passwort ist zu lang." }),
    confirm: z.string().max(200),
  })
  .refine((v) => v.password === v.confirm, { error: "Die beiden neuen Passwörter stimmen nicht überein.", path: ["confirm"] })
  .refine((v) => v.password !== v.current, { error: "Bitte wähle ein anderes Passwort als bisher.", path: ["password"] });

/** Passwort ändern (Einstellungen → Konto): mit dem aktuellen Passwort; andere Geräte werden abgemeldet. */
export async function changePassword(_prev: AccountState, formData: FormData): Promise<AccountState> {
  const parsed = passwordSchema.safeParse({ current: formData.get("current"), password: formData.get("password"), confirm: formData.get("confirm") });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Bitte Eingaben prüfen." };
  const who = await guard("password");
  if ("error" in who) return who;
  if (!(await currentPasswordOk(who.email, parsed.data.current))) return { error: WRONG_PASSWORD };

  const db = await createUserClient();
  const { error } = await db.auth.updateUser({ password: parsed.data.password });
  if (error) {
    if (error.code === "weak_password") return { error: "Dieses Passwort ist zu leicht zu erraten oder ist in bekannten Datenlecks aufgetaucht. Bitte wähle ein anderes." };
    if (error.code === "same_password") return { error: "Bitte wähle ein anderes Passwort als bisher." };
    log.warn("account.password_change_failed", { error: new Error(error.code ?? "unbekannt") });
    return { error: "Das Passwort ließ sich nicht ändern. Bitte versuch es noch einmal." };
  }
  await db.auth.signOut({ scope: "others" });
  return { ok: "Passwort geändert. Andere Geräte sind abgemeldet." };
}

const emailSchema = z.object({
  email: z.email({ error: "Bitte eine gültige E-Mail angeben." }).max(200),
  current: z.string().min(1, { error: "Bitte das aktuelle Passwort angeben." }).max(200),
});

/**
 * E-Mail ändern: Supabase schickt an BEIDE Adressen einen Link (double_confirm_changes) – erst wenn beide bestätigt
 * sind, gilt die neue Adresse. So kann niemand mit einer offenen Sitzung das Konto unbemerkt übernehmen.
 */
export async function changeEmail(_prev: AccountState, formData: FormData): Promise<AccountState> {
  const parsed = emailSchema.safeParse({ email: formData.get("email"), current: formData.get("current") });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Bitte Eingaben prüfen." };
  const who = await guard("email");
  if ("error" in who) return who;
  const config = getConfig();
  const email = parsed.data.email.toLowerCase();
  if (email === who.email.toLowerCase()) return { error: "Das ist schon deine E-Mail-Adresse." };
  if (!config.isDemo && DEMO_EMAIL.test(email)) return { error: "Diese Adresse gehört zur Demo und ist hier nicht möglich." };
  if (!(await currentPasswordOk(who.email, parsed.data.current))) return { error: WRONG_PASSWORD };

  const db = await createUserClient();
  const { error } = await db.auth.updateUser({ email }, { emailRedirectTo: `${config.baseUrl}/auth/bestaetigen` });
  if (error) {
    // Neutral: verrät nicht, ob die Adresse schon zu einem anderen Konto gehört
    log.warn("account.email_change_failed", { error: new Error(error.code ?? "unbekannt") });
    return { error: "Die Änderung ließ sich nicht starten. Bitte prüfe die Adresse oder versuch es später noch einmal." };
  }
  return { ok: "Fast geschafft: Wir haben dir an die bisherige und an die neue Adresse je einen Link geschickt. Erst wenn du beide geöffnet hast, gilt die neue Adresse." };
}

const confirmSchema = z.object({ tokenHash: z.string().regex(/^[A-Za-z0-9_-]{20,200}$/) });

/**
 * Link aus einer der beiden E-Mails zur Adressänderung einlösen (auf Knopfdruck – siehe confirmRecovery).
 * Supabase übernähme die neue Adresse schon beim ersten Link; die App wartet, bis BEIDE geöffnet wurden
 * (Datenbankfunktion confirm_email_change_step), und löst erst dann ein.
 */
export async function confirmEmailChange(formData: FormData): Promise<void> {
  if (getConfig().publicDemo) redirect("/login");
  const parsed = confirmSchema.safeParse({ tokenHash: formData.get("token_hash") });
  if (!parsed.success) redirect("/login?grund=link-abgelaufen");
  if (!(await rateLimit(`email-confirm:ip:${await clientIp()}`, 20, 15 * 60_000)).ok) redirect("/login?grund=link-abgelaufen");
  const { data: step, error: stepError } = await createServiceClient().rpc("confirm_email_change_step", { p_token_hash: parsed.data.tokenHash });
  const result = (step ?? {}) as { status?: string; token_hash?: string };
  if (stepError || result.status === "invalid" || !result.status) redirect("/login?grund=link-abgelaufen");
  if (result.status === "partial") redirect("/auth/bestaetigen?ergebnis=email-teil");
  const db = await createUserClient();
  const { error } = await db.auth.verifyOtp({ type: "email_change", token_hash: result.token_hash ?? "" });
  if (error) redirect("/login?grund=link-abgelaufen");
  log.info("account.email_changed");
  redirect("/einstellungen?konto=email-geaendert#konto");
}

function deletionFail(e: unknown): AccountState {
  if (e instanceof AuthorizationError) return { error: "Das kann nur die Inhaberin oder der Inhaber." };
  if (e instanceof DeletionError) return { error: e.message };
  log.error("account.deletion_action_failed", { error: e instanceof Error ? e : new Error("unbekannt") });
  return { error: "Das hat nicht geklappt. Bitte versuch es noch einmal." };
}

/** Betrieb löschen beauftragen – nur Inhaber·in, Bestätigung mit dem Namen des Betriebs und dem Passwort. */
export async function requestDeletion(_prev: AccountState, formData: FormData): Promise<AccountState> {
  const demo = publicDemoBlock();
  if (demo) return { error: demo.error };
  try {
    const ctx = await requireStaff(["owner"]);
    const confirmName = String(formData.get("confirmName") ?? "").trim();
    const current = String(formData.get("current") ?? "");
    if (confirmName !== ctx.businessName) return { error: "Der Name stimmt nicht. Bitte gib ihn genau so ein, wie er oben steht." };
    const { data } = await ctx.db.auth.getUser();
    if (!(await rateLimit(`account:delete:${ctx.userId}`, 5, 60 * 60_000)).ok) return { error: "Zu viele Versuche. Bitte warte etwas." };
    if (!data.user?.email || !(await currentPasswordOk(data.user.email, current))) return { error: WRONG_PASSWORD };
    const { purgeAfter } = await requestBusinessDeletion(createServiceClient(), ctx.config, { businessId: ctx.businessId, userId: ctx.userId });
    revalidatePath("/", "layout");
    return { ok: `Die Löschung ist beauftragt. Am ${purgeAfter.toLocaleDateString("de-DE", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Berlin" })} wird der Betrieb endgültig gelöscht – bis dahin kannst du sie hier zurücknehmen.` };
  } catch (e) {
    return deletionFail(e);
  }
}

/** Beauftragte Löschung zurücknehmen – nur Inhaber·in. */
export async function cancelDeletion(): Promise<AccountState> {
  const demo = publicDemoBlock();
  if (demo) return { error: demo.error };
  try {
    const ctx = await requireStaff(["owner"]);
    await cancelBusinessDeletion(createServiceClient(), ctx.config, { businessId: ctx.businessId, userId: ctx.userId });
    revalidatePath("/", "layout");
    return { ok: "Die Löschung ist zurückgenommen. Alles bleibt, wie es war; dein Abo läuft weiter." };
  } catch (e) {
    return deletionFail(e);
  }
}
