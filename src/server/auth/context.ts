import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getConfig, type AppConfig } from "@/server/config";
import { createUserClient, type Db } from "@/server/supabase/clients";

export type StaffRole = "owner" | "admin" | "staff";

export type StaffContext = {
  userId: string;
  studioId: string;
  studioName: string;
  role: StaffRole;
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

/**
 * Ermittelt Nutzer und Studio-Mitgliedschaft aus der verifizierten Sitzung.
 * Quelle der Berechtigung ist ausschließlich staff_memberships (nicht user_metadata).
 * Prototyp: Bei mehreren Studios wird das zuerst angelegte verwendet.
 */
export const getStaffContext = cache(async (): Promise<StaffContext | null> => {
  const config = getConfig();
  const db = await createUserClient();
  const { data: userData, error } = await db.auth.getUser();
  if (error || !userData.user) return null;

  const { data: membership } = await db
    .from("staff_memberships")
    .select("studio_id, role, display_name, created_at, studios(name)")
    .eq("user_id", userData.user.id)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (!membership) return null;

  return {
    userId: userData.user.id,
    studioId: membership.studio_id,
    studioName: membership.studios?.name ?? "",
    role: membership.role as StaffRole,
    displayName: membership.display_name,
    db,
    config,
  };
});

/** Für Seiten: leitet ohne gültige Sitzung/Mitgliedschaft zum Login. */
export async function requireStaffPage(): Promise<StaffContext> {
  const ctx = await getStaffContext();
  if (!ctx) redirect("/login?grund=zugang");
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
