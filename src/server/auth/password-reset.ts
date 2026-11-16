"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { clientIp } from "@/server/client-ip";
import { getConfig } from "@/server/config";
import { loginProblem, membershipKinds, passwordResetDecision } from "@/server/auth/instance";
import { recoverySessionOk } from "@/server/auth/recovery";
import { PUBLIC_DEMO_BLOCKED } from "@/server/demo/public-demo";
import { log } from "@/server/log";
import { rateLimit } from "@/server/rate-limit";
import { createServiceClient, createUserClient } from "@/server/supabase/clients";
import { verifyTurnstile } from "@/server/turnstile";

export type ResetRequestState = { error?: string; sent?: boolean };
export type NewPasswordState = { error?: string };

/** Ziel des Links in der E-Mail – muss in Supabase unter „Redirect URLs“ eingetragen sein. */
const RECOVERY_CALLBACK_PATH = "/auth/bestaetigen";

const requestSchema = z.object({ email: z.email({ error: "Bitte eine gültige E-Mail angeben." }).max(200) });

/**
 * Schickt einen Link zum Zurücksetzen. Die Antwort ist immer dieselbe – sie verrät nicht, ob es das Konto gibt.
 * Grenzen: je Adresse 3 und je Anschluss 10 Anfragen pro Stunde (Supabase begrenzt zusätzlich die Mails).
 */
export async function requestPasswordReset(_prev: ResetRequestState, formData: FormData): Promise<ResetRequestState> {
  const config = getConfig();
  const parsed = requestSchema.safeParse({ email: formData.get("email") });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Bitte eine gültige E-Mail angeben." };
  const email = parsed.data.email.toLowerCase();
  const decision = passwordResetDecision(config, email);
  if (decision === "blocked") return { error: PUBLIC_DEMO_BLOCKED };

  const ip = await clientIp();
  if (!(await rateLimit(`reset:ip:${ip}`, 10, 60 * 60_000)).ok) return { error: "Zu viele Anfragen. Bitte versuch es später noch einmal." };
  if (config.turnstile) {
    const check = await verifyTurnstile(String(formData.get("cf-turnstile-response") ?? ""), { secret: config.turnstile.secretKey, ip, expectedAction: "reset" });
    if (!check.ok) {
      return { error: check.reason === "unreachable" ? "Die Sicherheitsprüfung ist gerade nicht erreichbar. Bitte versuch es gleich noch einmal." : "Bitte bestätige kurz, dass du kein Bot bist, und versuch es noch einmal." };
    }
  }
  // Grenze je Adresse: still – sonst ließe sich ablesen, welche Adressen angefragt wurden
  if (decision === "skip" || !(await rateLimit(`reset:email:${email}`, 3, 60 * 60_000)).ok) return { sent: true };

  const db = await createUserClient();
  const { error } = await db.auth.resetPasswordForEmail(email, { redirectTo: `${config.baseUrl}${RECOVERY_CALLBACK_PATH}` });
  // Fehler (z. B. Mail-Grenze von Supabase) nur ins Protokoll – die Antwort bleibt neutral
  if (error) log.warn("auth.password_reset_failed", { error: new Error(error.code ?? error.message) });
  return { sent: true };
}

const passwordSchema = z
  .object({
    password: z.string().min(12, { error: "Das Passwort braucht mindestens 12 Zeichen." }).max(200, { error: "Das Passwort ist zu lang." }),
    confirm: z.string().max(200),
  })
  .refine((v) => v.password === v.confirm, { error: "Die beiden Passwörter stimmen nicht überein.", path: ["confirm"] });

/** Neues Passwort nach dem Link aus der E-Mail. Andere Sitzungen des Kontos werden dabei abgemeldet. */
export async function setNewPassword(_prev: NewPasswordState, formData: FormData): Promise<NewPasswordState> {
  const config = getConfig();
  if (config.publicDemo) return { error: PUBLIC_DEMO_BLOCKED };
  const parsed = passwordSchema.safeParse({ password: formData.get("password"), confirm: formData.get("confirm") });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Bitte Eingaben prüfen." };

  const db = await createUserClient();
  const { data: userData } = await db.auth.getUser();
  if (!userData.user || !(await recoverySessionOk(db))) return { error: "Der Link ist abgelaufen. Bitte fordere einen neuen an." };
  const ip = await clientIp();
  if (!(await rateLimit(`new-password:ip:${ip}`, 10, 15 * 60_000)).ok) return { error: "Zu viele Versuche. Bitte warte einige Minuten." };

  const { error } = await db.auth.updateUser({ password: parsed.data.password });
  if (error) {
    if (error.code === "same_password") return { error: "Bitte wähle ein anderes Passwort als bisher." };
    if (error.code === "weak_password") return { error: "Dieses Passwort ist zu leicht zu erraten oder ist in bekannten Datenlecks aufgetaucht. Bitte wähle ein anderes." };
    if (error.code === "insufficient_aal") redirect("/login/code?next=/passwort/neu");
    log.warn("auth.password_update_failed", { error: new Error(error.code ?? error.message) });
    return { error: "Das Passwort ließ sich nicht ändern. Bitte fordere einen neuen Link an." };
  }
  // Wer das Passwort ändert, will meist auch fremde Sitzungen beenden
  await db.auth.signOut({ scope: "others" });

  const problem = loginProblem(config, userData.user.email ?? "", await membershipKinds(createServiceClient(), userData.user.id));
  if (problem) {
    await db.auth.signOut({ scope: "local" });
    redirect("/login?grund=passwort-neu");
  }
  redirect("/start");
}

const recoverySchema = z.union([
  z.object({ tokenHash: z.string().regex(/^[A-Za-z0-9_-]{20,200}$/), code: z.undefined() }),
  z.object({ code: z.string().regex(/^[A-Za-z0-9-]{20,200}$/), tokenHash: z.undefined() }),
]);

/**
 * Löst den Link aus der E-Mail ein – erst auf Knopfdruck (POST), damit Link-Scanner von Mailprogrammen
 * den einmaligen Link nicht beim Vorabruf verbrauchen. Danach besteht eine Sitzung nur zum Ändern des Passworts.
 */
export async function confirmRecovery(formData: FormData): Promise<void> {
  if (getConfig().publicDemo) redirect("/login");
  const parsed = recoverySchema.safeParse({ tokenHash: formData.get("token_hash") || undefined, code: formData.get("code") || undefined });
  if (!parsed.success) redirect("/passwort-vergessen?grund=abgelaufen");
  const ip = await clientIp();
  if (!(await rateLimit(`recovery:ip:${ip}`, 20, 15 * 60_000)).ok) redirect("/passwort-vergessen?grund=abgelaufen");
  const db = await createUserClient();
  const { error } = parsed.data.tokenHash
    ? await db.auth.verifyOtp({ type: "recovery", token_hash: parsed.data.tokenHash })
    : await db.auth.exchangeCodeForSession(parsed.data.code!);
  if (error) redirect("/passwort-vergessen?grund=abgelaufen");
  redirect("/passwort/neu");
}
