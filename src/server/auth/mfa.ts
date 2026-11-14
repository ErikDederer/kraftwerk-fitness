"use server";

import { publicDemoBlock } from "@/server/demo/public-demo";
import { redirect } from "next/navigation";
import { z } from "zod";
import { safeNextPath } from "@/domain/team";
import { getConfig } from "@/server/config";
import { rateLimit } from "@/server/rate-limit";
import { createServiceClient, createUserClient } from "@/server/supabase/clients";

/**
 * Zwei-Faktor-Anmeldung mit Authenticator-App (TOTP über Supabase Auth).
 * Geheimnis und Prüfung liegen bei Supabase Auth; die App speichert nichts davon.
 */
export type MfaResult<T = undefined> = { ok: true; data?: T } | { ok: false; error: string };
const code = z.string().trim().regex(/^\d{6}$/, { error: "Der Code hat 6 Ziffern." });

async function session() {
  getConfig();
  const db = await createUserClient();
  const { data } = await db.auth.getUser();
  return data.user ? { db, userId: data.user.id } : null;
}

/** Protokoll je Betrieb der Person – ohne Details zum Faktor. */
async function audit(userId: string, action: string) {
  const svc = createServiceClient();
  const { data } = await svc.from("staff_memberships").select("business_id").eq("user_id", userId).limit(50);
  if (data?.length) {
    await svc.from("audit_events").insert(data.map((m) => ({ business_id: m.business_id, actor_type: "staff", actor_user_id: userId, action })));
  }
}

/** Schritt 1: neuen Faktor anlegen – liefert QR-Code und Schlüssel für die Authenticator-App. */
export async function startMfaEnrollment(): Promise<MfaResult<{ factorId: string; qr: string; secret: string }>> {
  // In der öffentlichen Demo gesperrt (wirkt nach außen, verändert Konten oder nimmt echte Daten auf)
  const demoBlock = publicDemoBlock();
  if (demoBlock) return demoBlock;
  const s = await session();
  if (!s) return { ok: false, error: "Bitte melde dich an." };
  if (!(await rateLimit(`mfa-enroll:${s.userId}`, 10, 60 * 60_000)).ok) return { ok: false, error: "Zu viele Versuche. Bitte später erneut." };
  // angefangene, nie bestätigte Einrichtungen aufräumen
  const { data: factors } = await s.db.auth.mfa.listFactors();
  for (const f of factors?.all ?? []) {
    if (f.factor_type === "totp" && f.status !== "verified") await s.db.auth.mfa.unenroll({ factorId: f.id });
  }
  const { data, error } = await s.db.auth.mfa.enroll({ factorType: "totp", friendlyName: `Authenticator ${new Date().toISOString().slice(0, 10)}` });
  if (error || !data) return { ok: false, error: "Die Einrichtung ist gerade nicht möglich. Bitte versuch es noch einmal." };
  return { ok: true, data: { factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret } };
}

/** Schritt 2: mit dem ersten Code bestätigen – ab dann gilt die Zwei-Faktor-Anmeldung. */
export async function confirmMfaEnrollment(factorId: string, input: string): Promise<MfaResult> {
  // In der öffentlichen Demo gesperrt (wirkt nach außen, verändert Konten oder nimmt echte Daten auf)
  const demoBlock = publicDemoBlock();
  if (demoBlock) return demoBlock;
  const s = await session();
  if (!s) return { ok: false, error: "Bitte melde dich an." };
  const parsed = code.safeParse(input);
  if (!parsed.success || !z.uuid().safeParse(factorId).success) return { ok: false, error: "Der Code hat 6 Ziffern." };
  if (!(await rateLimit(`mfa-verify:${s.userId}`, 10, 15 * 60_000)).ok) return { ok: false, error: "Zu viele Versuche. Bitte warte einige Minuten." };
  const { error } = await s.db.auth.mfa.challengeAndVerify({ factorId, code: parsed.data });
  if (error) return { ok: false, error: "Der Code stimmt nicht. Prüf die Uhrzeit deines Handys und versuch den nächsten Code." };
  await audit(s.userId, "security.mfa_enabled");
  return { ok: true };
}

/** Zwei-Faktor-Anmeldung ausschalten – nur aus einer Sitzung, die den Code schon bestätigt hat. */
export async function removeMfa(): Promise<MfaResult> {
  const s = await session();
  if (!s) return { ok: false, error: "Bitte melde dich an." };
  const { data: factors } = await s.db.auth.mfa.listFactors();
  let removed = 0;
  for (const f of factors?.totp ?? []) {
    const { error } = await s.db.auth.mfa.unenroll({ factorId: f.id });
    if (error) return { ok: false, error: "Ausschalten nicht möglich. Melde dich neu an und bestätige zuerst deinen Code." };
    removed++;
  }
  if (removed) await audit(s.userId, "security.mfa_disabled");
  return { ok: true };
}

export type MfaLoginState = { error?: string };

/** Zweiter Schritt der Anmeldung: Code aus der Authenticator-App. */
export async function verifyMfaLogin(_prev: MfaLoginState, formData: FormData): Promise<MfaLoginState> {
  const s = await session();
  if (!s) redirect("/login");
  const parsed = code.safeParse(formData.get("code"));
  if (!parsed.success) return { error: "Der Code hat 6 Ziffern." };
  if (!(await rateLimit(`mfa-login:${s.userId}`, 8, 15 * 60_000)).ok) return { error: "Zu viele Versuche. Bitte warte einige Minuten." };
  const { data: factors } = await s.db.auth.mfa.listFactors();
  const factor = factors?.totp?.[0];
  if (!factor) redirect("/start");
  const { error } = await s.db.auth.mfa.challengeAndVerify({ factorId: factor.id, code: parsed.data });
  if (error) return { error: "Der Code stimmt nicht oder ist abgelaufen. Nimm den aktuellen Code aus deiner App." };
  redirect(safeNextPath(formData.get("next")) ?? "/start");
}
