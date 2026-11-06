import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getConfig, type AppConfig } from "@/server/config";
import { createUserClient, type Db } from "@/server/supabase/clients";

export type StaffRole = "owner" | "admin" | "staff";

export type StaffContext = {
  userId: string;
  businessId: string;
  businessName: string;
  /** Name der digitalen Assistenz dieses Studios */
  assistantName: string;
  role: StaffRole;
  /** Alle Studios, in denen die Person Mitglied ist (für den Studio-Wechsel) */
  businesses: { id: string; name: string; role: StaffRole }[];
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

/** Cookie mit dem gewählten Studio. Nur ein Hinweis – geprüft wird immer gegen staff_memberships. */
export const ACTIVE_BUSINESS_COOKIE = "tresen_business";

/**
 * Ermittelt Nutzer und Studio-Mitgliedschaft aus der verifizierten Sitzung.
 * Quelle der Berechtigung ist ausschließlich staff_memberships (nicht user_metadata).
 * Bei mehreren Studios gilt das per Cookie gewählte – sofern die Person dort Mitglied ist –,
 * sonst das zuerst angelegte.
 */
export const getStaffContext = cache(async (): Promise<StaffContext | null> => {
  const config = getConfig();
  const db = await createUserClient();
  const { data: userData, error } = await db.auth.getUser();
  if (error || !userData.user) return null;

  const { data: memberships } = await db
    .from("staff_memberships")
    .select("business_id, role, display_name, created_at, businesses(name, assistant_name)")
    .eq("user_id", userData.user.id)
    .order("created_at", { ascending: true })
    .limit(50);
  if (!memberships?.length) return null;

  const wanted = (await cookies()).get(ACTIVE_BUSINESS_COOKIE)?.value;
  const membership = memberships.find((m) => m.business_id === wanted) ?? memberships[0];

  return {
    userId: userData.user.id,
    businessId: membership.business_id,
    businessName: membership.businesses?.name ?? "",
    assistantName: membership.businesses?.assistant_name ?? "",
    role: membership.role as StaffRole,
    displayName: membership.display_name,
    businesses: memberships.map((m) => ({ id: m.business_id, name: m.businesses?.name ?? "", role: m.role as StaffRole })),
    db,
    config,
  };
});

/** Verifizierte Sitzung (ohne Studio-Bezug) – für Registrierung/Onboarding. */
export const getSessionUser = cache(async (): Promise<{ id: string; email: string | null; db: Db; config: AppConfig } | null> => {
  const config = getConfig();
  const db = await createUserClient();
  const { data, error } = await db.auth.getUser();
  if (error || !data.user) return null;
  return { id: data.user.id, email: data.user.email ?? null, db, config };
});

/** Für Seiten: ohne Sitzung → Login; angemeldet, aber ohne Studio → Einrichtung. */
export async function requireStaffPage(): Promise<StaffContext> {
  const ctx = await getStaffContext();
  if (!ctx) {
    if (await getSessionUser()) redirect("/onboarding");
    redirect("/login?grund=zugang");
  }
  return ctx;
}

/** Für Server Actions: wirft ohne Sitzung oder bei fehlender Rolle. */
export async function requireStaff(roles: StaffRole[] = ["owner", "admin", "staff"]): Promise<StaffContext> {
  const ctx = await getStaffContext();
  if (!ctx) throw new AuthorizationError("Bitte melde dich an.");
  if (!roles.includes(ctx.role)) throw new AuthorizationError();
  return ctx;
}

export const ROLE_LABELS: Record<StaffRole, string> = {
  owner: "Inhaber·in",
  admin: "Admin",
  staff: "Team",
};
