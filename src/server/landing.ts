import "server-only";
import { parseBranchPackage } from "@/domain/branch-schema";
import type { BranchPackage, Landing } from "@/domain/branches";
import type { LandingSlug } from "@/domain/landing";
import type { Db } from "@/server/supabase/clients";

export type LandingData = {
  slug: LandingSlug;
  /** Paket mit den Inhalten der Seite */
  pkg: BranchPackage & { landing: Landing };
  /** Weitere Branchen derselben Unterseite (z. B. Nägel, Kosmetik unter „beauty“) */
  siblings: { code: string; name: string }[];
};

/** Inhalte einer Branchen-Unterseite. Öffentlich lesbar (RLS: aktive Pakete). */
export async function getLanding(db: Db, slug: LandingSlug): Promise<LandingData | null> {
  const { data } = await db.from("branch_packages").select("*").eq("landing_slug", slug).eq("active", true).order("sort");
  const pkgs = (data ?? []).map(parseBranchPackage).filter((p): p is BranchPackage => p !== null);
  const main = pkgs.find((p) => p.landing);
  if (!main?.landing) return null;
  return {
    slug,
    pkg: main as LandingData["pkg"],
    siblings: pkgs.filter((p) => p.code !== main.code).map((p) => ({ code: p.code, name: p.name })),
  };
}

export type LandingTile = { slug: string; name: string; icon: string; headline: string; group: string };

/** Kacheln aller Unterseiten für die neutrale Startseite. */
export async function listLandingTiles(db: Db): Promise<LandingTile[]> {
  const { data } = await db
    .from("branch_packages")
    .select("landing_slug, name, icon, group_name, landing, sort")
    .eq("active", true)
    .not("landing", "is", null)
    .order("sort");
  return (data ?? [])
    .filter((p) => p.landing_slug)
    .map((p) => {
      const l = p.landing as { title?: string; headline?: string } | null;
      // „KI-Rezeption für Restaurants, Cafés & Bars“ → „Restaurants, Cafés & Bars“
      const name = l?.title?.replace(/^KI-Rezeption für\s+/i, "") || p.name;
      return { slug: p.landing_slug as string, name, icon: p.icon, headline: l?.headline ?? "", group: p.group_name };
    });
}

export type PublicPlan = {
  code: string;
  name: string;
  description: string;
  monthly_price_cents: number;
  included_budget_cents: number;
  chain_discount_percent: number;
  features: string[];
};

export async function listPublicPlans(db: Db): Promise<PublicPlan[]> {
  const { data } = await db
    .from("plans")
    .select("code, name, description, monthly_price_cents, included_budget_cents, chain_discount_percent, features")
    .order("sort");
  return data ?? [];
}
