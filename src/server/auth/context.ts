import { visibleOnInstance } from "@/server/auth/instance";
import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getConfig, type AppConfig } from "@/server/config";
import { createUserClient, type Db } from "@/server/supabase/clients";
import { getBranchPackage } from "@/server/branches";
import type { BranchPackage } from "@/domain/branches";

export type StaffRole = "owner" | "admin" | "staff";

export type StaffContext = {
  userId: string;
  businessId: string;
  businessName: string;
  /** Name der digitalen Assistenz dieses Betriebs */
  assistantName: string;
  role: StaffRole;
  /** Alle Betriebe, in denen die Person zum Team gehört (für den Betriebswechsel) */
  businesses: { id: string; name: string; role: StaffRole; branchName: string }[];
  /** Branchenpaket des aktiven Betriebs (Wörterbuch, Buchungsmodell, Fragebogen …) */
  branch: BranchPackage;
  /** Buchungslink der eigenen Software – gesetzt: kein eigener Kalender, die Assistentin verschickt den Link */
  externalBookingUrl: string | null;
  displayName: string;
  /** Client mit Nutzersitzung – RLS aktiv */
  db: Db;
  config: AppConfig;
};

export class AuthorizationError extends Error {
  constructor(message = "Keine Berechtigung für diese Aktion.") {
    super(message);
    this.name = "AuthorizationError";
  }
}

/** Cookie mit dem gewählten Betrieb. Nur ein Hinweis – geprüft wird immer gegen staff_memberships. */
export const ACTIVE_BUSINESS_COOKIE = "tresen_business";

/**
 * Ermittelt Nutzer und Betriebszugehörigkeit aus der verifizierten Sitzung.
 * Quelle der Berechtigung ist ausschließlich staff_memberships (nicht user_metadata).
 * Bei mehreren Betrieben gilt das per Cookie gewählte – sofern die Person dort zum Team gehört –,
 * sonst das zuerst angelegte.
 */
export const getStaffContext = cache(async (): Promise<StaffContext | null> => {
  const config = getConfig();
  const db = await createUserClient();
  const { data: userData, error } = await db.auth.getUser();
  if (error || !userData.user) return null;
  // Zwei-Faktor-Anmeldung eingerichtet, aber in dieser Sitzung noch nicht bestätigt: kein Zugang
  if (await needsSecondFactor()) return null;

  const { data: allMemberships } = await db
    .from("staff_memberships")
    .select("business_id, role, display_name, created_at, businesses(name, assistant_name, branch_code, external_booking_url, is_demo, branch_packages(name))")
    .eq("user_id", userData.user.id)
    .order("created_at", { ascending: true })
    .limit(50);
  // Ein Projekt, zwei Instanzen: Demo zeigt nur Demo-Betriebe, der Echtbetrieb nie welche
  const memberships = (allMemberships ?? []).filter((m) => visibleOnInstance(config, m.businesses?.is_demo));
  if (!memberships.length) return null;

  const wanted = (await cookies()).get(ACTIVE_BUSINESS_COOKIE)?.value;
  const membership = memberships.find((m) => m.business_id === wanted) ?? memberships[0];
  const branch = await getBranchPackage(db, membership.businesses?.branch_code ?? "");

  return {
    userId: userData.user.id,
    businessId: membership.business_id,
    businessName: membership.businesses?.name ?? "",
    assistantName: membership.businesses?.assistant_name ?? "",
    role: membership.role as StaffRole,
    displayName: membership.display_name,
    businesses: memberships.map((m) => ({
      id: m.business_id,
      name: m.businesses?.name ?? "",
      role: m.role as StaffRole,
      branchName: m.businesses?.branch_packages?.name ?? "",
    })),
    branch,
    externalBookingUrl: membership.businesses?.external_booking_url ?? null,
    db,
    config,
  };
});

/** Hat die Person einen bestätigten zweiten Faktor, den diese Sitzung noch nicht benutzt hat? */
export const needsSecondFactor = cache(async (): Promise<boolean> => {
  const db = await createUserClient();
  // Stufe der Sitzung aus dem geprüften Token, Faktoren vom Auth-Server – nie aus ungeprüften Cookie-Daten
  const [{ data: claims }, { data: user }] = await Promise.all([db.auth.getClaims(), db.auth.getUser()]);
  if (!user.user) return false;
  const verified = (user.user.factors ?? []).some((f) => f.status === "verified");
  return verified && (claims?.claims as { aal?: string } | undefined)?.aal !== "aal2";
});

/** Verifizierte Sitzung (ohne Betriebsbezug) – für Registrierung/Onboarding. */
export const getSessionUser = cache(async (): Promise<{ id: string; email: string | null; branchHint: string | null; db: Db; config: AppConfig } | null> => {
  const config = getConfig();
  const db = await createUserClient();
  const { data, error } = await db.auth.getUser();
  if (error || !data.user) return null;
  // Bei der Registrierung gewählte Branche – nur Vorbelegung, keine Berechtigung (user_metadata ist änderbar)
  const hint = (data.user.user_metadata as { branch_code?: unknown } | undefined)?.branch_code;
  const branchHint = typeof hint === "string" && /^[a-z][a-z0-9_]{1,39}$/.test(hint) ? hint : null;
  return { id: data.user.id, email: data.user.email ?? null, branchHint, db, config };
});

/** Für Seiten: ohne Sitzung → Login; angemeldet, aber ohne Betrieb → Einrichtung. */
export async function requireStaffPage(): Promise<StaffContext> {
  const ctx = await getStaffContext();
  if (!ctx) {
    if (await needsSecondFactor()) redirect("/login/code");
    if (await getSessionUser()) redirect("/onboarding");
    redirect("/login?grund=zugang");
  }
  return ctx;
}

/** Für Server Actions: wirft ohne Sitzung oder bei fehlender Rolle. */
export async function requireStaff(roles: StaffRole[] = ["owner", "admin", "staff"]): Promise<StaffContext> {
  const ctx = await getStaffContext();
  if (!ctx) throw new AuthorizationError((await needsSecondFactor()) ? "Bitte bestätige die Anmeldung mit dem Code aus deiner App." : "Bitte melde dich an.");
  if (!roles.includes(ctx.role)) throw new AuthorizationError();
  return ctx;
}

export const ROLE_LABELS: Record<StaffRole, string> = {
  owner: "Inhaber·in",
  admin: "Admin",
  staff: "Team",
};
