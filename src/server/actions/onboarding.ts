"use server";

import { clientIp } from "@/server/client-ip";
import { verifyTurnstile } from "@/server/turnstile";
import { publicDemoBlock } from "@/server/demo/public-demo";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ACTIVE_BUSINESS_COOKIE, AuthorizationError, getSessionUser, requireStaff } from "@/server/auth/context";
import { BillingError, createCheckoutSession, createPortalSession } from "@/server/billing/stripe";
import { isChannelKey } from "@/domain/channels";
import { connectWebChat, disconnectChannel, simulateChannel } from "@/server/chatwoot/channels";
import { provisionChatwoot, type ProvisionResult } from "@/server/chatwoot/platform";
import { getConfig } from "@/server/config";
import { createBusinessForUser } from "@/server/onboarding/business";
import { rateLimit } from "@/server/rate-limit";
import { createServiceClient, createUserClient } from "@/server/supabase/clients";
import type { ActionResult } from "./inbox";

export type RegisterState = { error?: string; confirmEmail?: boolean };

const registerSchema = z.object({
  email: z.email({ error: "Bitte eine gültige E-Mail angeben." }).max(200),
  password: z.string().min(12, { error: "Das Passwort braucht mindestens 12 Zeichen." }).max(200),
  business: z.literal("on", { error: "Bitte bestätige, dass du als Unternehmer (§ 14 BGB) handelst – Tresen AI gibt es nur für Betriebe." }),
  terms: z.literal("on", { error: "Bitte AGB und Datenschutzhinweise akzeptieren." }),
  // Honeypot gegen einfache Bots (muss leer bleiben)
  website: z.string().max(0).optional(),
  // Gewählte Branche (nur Vorbelegung für die Einrichtung, keine Berechtigung)
  branch: z.string().regex(/^[a-z][a-z0-9_]{1,39}$/).optional(),
});

/** Registrierung (E-Mail + Passwort). Mit E-Mail-Bestätigung geht es nach dem Klick auf den Link weiter. */
export async function registerAccount(_prev: RegisterState, formData: FormData): Promise<RegisterState> {
  // In der öffentlichen Demo gesperrt (wirkt nach außen, verändert Konten oder nimmt echte Daten auf)
  const demoBlock = publicDemoBlock();
  if (demoBlock) return demoBlock;
  const config = getConfig();
  if (!config.signupEnabled) return { error: "Die Registrierung ist derzeit geschlossen." };
  const parsed = registerSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
    business: formData.get("business"),
    terms: formData.get("terms"),
    website: formData.get("website") ?? "",
    branch: formData.get("branch") || undefined,
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Bitte Eingaben prüfen." };
  const ip = await clientIp();
  if (!(await rateLimit(`signup:ip:${ip}`, 5, 60 * 60_000)).ok) return { error: "Zu viele Registrierungen. Bitte später erneut versuchen." };
  // Bot-Schutz: Turnstile-Token auf dem Server prüfen (nur wenn eingerichtet)
  if (config.turnstile) {
    const check = await verifyTurnstile(String(formData.get("cf-turnstile-response") ?? ""), { secret: config.turnstile.secretKey, ip, expectedAction: "signup" });
    if (!check.ok) {
      return { error: check.reason === "unreachable" ? "Die Sicherheitsprüfung ist gerade nicht erreichbar. Bitte versuch es gleich noch einmal." : "Bitte bestätige kurz, dass du kein Bot bist, und versuch es noch einmal." };
    }
  }

  const db = await createUserClient();
  const { data, error } = await db.auth.signUp({
    email: parsed.data.email.toLowerCase(),
    password: parsed.data.password,
    options: {
      emailRedirectTo: `${config.baseUrl}/onboarding${parsed.data.branch ? `?branche=${parsed.data.branch}` : ""}`,
      data: parsed.data.branch ? { branch_code: parsed.data.branch } : undefined,
    },
  });
  // Neutrale Meldung – verrät nicht, ob die E-Mail schon registriert ist
  if (error) return { error: "Registrierung nicht möglich. Bitte Angaben prüfen oder anmelden." };
  if (!data.session) return { confirmEmail: true };
  redirect(parsed.data.branch ? `/onboarding?branche=${parsed.data.branch}` : "/onboarding");
}

const businessSchema = z.object({
  businessName: z.string().trim().min(2, { error: "Bitte den Namen des Betriebs angeben." }).max(120),
  displayName: z.string().trim().min(2, { error: "Bitte gib deinen Namen an." }).max(80),
  planCode: z.string().regex(/^[a-z0-9_]{2,30}$/),
  branchCode: z.string({ error: "Bitte wähle aus, was für ein Betrieb du bist." }).regex(/^[a-z][a-z0-9_]{1,39}$/, { error: "Bitte wähle aus, was für ein Betrieb du bist." }),
});

export type BusinessState = { error?: string };

/** Schritt 1: Betrieb anlegen (Inhaber·in = angemeldete Person). */
export async function createBusiness(_prev: BusinessState, formData: FormData): Promise<BusinessState> {
  // In der öffentlichen Demo gesperrt (wirkt nach außen, verändert Konten oder nimmt echte Daten auf)
  const demoBlock = publicDemoBlock();
  if (demoBlock) return demoBlock;
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const parsed = businessSchema.safeParse({
    businessName: formData.get("businessName"),
    displayName: formData.get("displayName"),
    planCode: formData.get("planCode"),
    branchCode: formData.get("branchCode"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Bitte Eingaben prüfen." };
  if (!(await rateLimit(`create-business:${user.id}`, 5, 60 * 60_000)).ok) return { error: "Zu viele Versuche. Bitte später erneut." };
  const r = await createBusinessForUser(createServiceClient(), { userId: user.id, ...parsed.data, isDemo: getConfig().isDemo });
  if (!r.ok) return { error: r.error };
  (await cookies()).set(ACTIVE_BUSINESS_COOKIE, r.businessId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 180,
  });
  // Team-Inbox gleich mit anlegen (Account, Bot, Team, Einrichtungs-Nutzer) – die Inhaberin sieht davon nichts.
  // Schlägt das fehl (z. B. Inbox gerade nicht erreichbar), bietet „Kanäle“ einen Knopf zum erneuten Versuch.
  await provisionChatwoot(createServiceClient(), user.config, { id: r.businessId, name: parsed.data.businessName }, { email: user.email ?? "", name: parsed.data.displayName }).catch(
    () => null,
  );
  redirect("/onboarding?schritt=kanaele");
}

/** Schritt 2: Team-Inbox automatisch einrichten (Platform API; Demo: simuliert). */
export async function setupInbox(): Promise<ActionResult<ProvisionResult>> {
  // In der öffentlichen Demo gesperrt (wirkt nach außen, verändert Konten oder nimmt echte Daten auf)
  const demoBlock = publicDemoBlock();
  if (demoBlock) return demoBlock;
  try {
    const ctx = await requireStaff(["owner"]);
    if (!(await rateLimit(`provision:${ctx.userId}`, 3, 60 * 60_000)).ok) return { ok: false, error: "Bitte später erneut versuchen." };
    const user = await getSessionUser();
    const r = await provisionChatwoot(createServiceClient(), ctx.config, { id: ctx.businessId, name: ctx.businessName }, { email: user?.email ?? "", name: ctx.displayName });
    if (!r.ok) return { ok: false, error: r.error };
    revalidatePath("/onboarding");
    revalidatePath("/einstellungen");
    return { ok: true, data: r };
  } catch (e) {
    return { ok: false, error: e instanceof AuthorizationError ? e.message : "Einrichtung fehlgeschlagen." };
  }
}

/** Website-Chat mit einem Klick verbinden (Inbox, Assistenz, Code). */
export async function connectWebsiteChat(): Promise<ActionResult<{ token: string }>> {
  // In der öffentlichen Demo gesperrt (wirkt nach außen, verändert Konten oder nimmt echte Daten auf)
  const demoBlock = publicDemoBlock();
  if (demoBlock) return demoBlock;
  try {
    const ctx = await requireStaff(["owner", "admin"]);
    if (!(await rateLimit(`webchat:${ctx.userId}`, 5, 60 * 60_000)).ok) return { ok: false, error: "Bitte später erneut versuchen." };
    const r = await connectWebChat(createServiceClient(), ctx.config, { id: ctx.businessId, name: ctx.businessName });
    if (!r.ok) return { ok: false, error: r.error };
    revalidatePath("/einstellungen");
    revalidatePath("/onboarding");
    return { ok: true, data: { token: r.token } };
  } catch (e) {
    return { ok: false, error: e instanceof AuthorizationError ? e.message : "Verbindung fehlgeschlagen." };
  }
}

/** Demo: Verbindung eines Kanals simulieren – es entsteht keine echte Inbox. */
export async function simulateChannelConnection(channel: string): Promise<ActionResult> {
  try {
    const ctx = await requireStaff(["owner", "admin"]);
    if (!ctx.config.isDemo) return { ok: false, error: "Nur im Demo-Modus." };
    if (!isChannelKey(channel)) return { ok: false, error: "Unbekannter Kanal." };
    if (!(await simulateChannel(createServiceClient(), ctx.businessId, channel))) return { ok: false, error: "Deine Team-Inbox ist noch nicht eingerichtet." };
    revalidatePath("/einstellungen");
    revalidatePath("/onboarding");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof AuthorizationError ? e.message : "Einrichtung fehlgeschlagen." };
  }
}

/** Kanal trennen (mit Bestätigung in der Oberfläche) – nur Inhaber·in/Admin. */
export async function disconnectChannelAction(channel: string): Promise<ActionResult> {
  // In der öffentlichen Demo gesperrt (wirkt nach außen, verändert Konten oder nimmt echte Daten auf)
  const demoBlock = publicDemoBlock();
  if (demoBlock) return demoBlock;
  try {
    const ctx = await requireStaff(["owner", "admin"]);
    if (!isChannelKey(channel)) return { ok: false, error: "Unbekannter Kanal." };
    if (!(await rateLimit(`channel-disconnect:${ctx.userId}`, 10, 60 * 60_000)).ok) return { ok: false, error: "Bitte später erneut versuchen." };
    const db = createServiceClient();
    const r = await disconnectChannel(db, ctx.config, ctx.businessId, channel);
    if (!r.ok) return r;
    await db.from("audit_events").insert({
      business_id: ctx.businessId,
      actor_type: "staff",
      actor_user_id: ctx.userId,
      action: "channel.disconnected",
      entity_type: "business",
      entity_id: ctx.businessId,
      details: { channel },
    });
    revalidatePath("/einstellungen");
    revalidatePath("/onboarding");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof AuthorizationError ? e.message : "Trennen fehlgeschlagen." };
  }
}

/** Schritt 5: Abo über Stripe Checkout abschließen. */
export async function startCheckout(): Promise<ActionResult<{ url: string }>> {
  // In der öffentlichen Demo gesperrt (wirkt nach außen, verändert Konten oder nimmt echte Daten auf)
  const demoBlock = publicDemoBlock();
  if (demoBlock) return demoBlock;
  try {
    const ctx = await requireStaff(["owner"]);
    const user = await getSessionUser();
    const url = await createCheckoutSession(createServiceClient(), ctx.config, ctx.businessId, user?.email ?? null);
    return { ok: true, data: { url } };
  } catch (e) {
    if (e instanceof AuthorizationError || e instanceof BillingError) return { ok: false, error: e.message };
    return { ok: false, error: "Zahlung konnte nicht gestartet werden." };
  }
}

export async function openBillingPortal(): Promise<ActionResult<{ url: string }>> {
  // In der öffentlichen Demo gesperrt (wirkt nach außen, verändert Konten oder nimmt echte Daten auf)
  const demoBlock = publicDemoBlock();
  if (demoBlock) return demoBlock;
  try {
    const ctx = await requireStaff(["owner"]);
    return { ok: true, data: { url: await createPortalSession(createServiceClient(), ctx.config, ctx.businessId) } };
  } catch (e) {
    if (e instanceof AuthorizationError || e instanceof BillingError) return { ok: false, error: e.message };
    return { ok: false, error: "Kundenportal nicht verfügbar." };
  }
}

/** Einrichtung als abgeschlossen markieren. */
export async function completeOnboarding(): Promise<void> {
  const ctx = await requireStaff(["owner", "admin"]);
  await ctx.db.from("businesses").update({ onboarding_completed_at: new Date().toISOString() }).eq("id", ctx.businessId);
  redirect("/start");
}
