import "server-only";
import type { AppConfig } from "@/server/config";
import type { Db } from "@/server/supabase/clients";

/**
 * Ein Supabase-Projekt, zwei Instanzen: Die Demo-Instanz (APP_MODE=demo) bearbeitet nur Demo-Betriebe,
 * der Echtbetrieb (APP_MODE=connected) nie. Planer und Versand holen den Bereich einmal je Takt und
 * begrenzen jede Abfrage darauf. Demo-Betriebe sind wenige – deshalb eine kurze ID-Liste statt Joins.
 */
export type BusinessScope = { kind: "demo" | "production"; demoIds: readonly string[] };

const NONE = "00000000-0000-0000-0000-000000000000";

/** null = keine Begrenzung (nur Tests: `businessScope: "all"`). */
export async function loadBusinessScope(db: Db, config: Pick<AppConfig, "isDemo" | "businessScope">): Promise<BusinessScope | null> {
  if (config.businessScope === "all") return null;
  const { data, error } = await db.from("businesses").select("id").eq("is_demo", true).limit(1000);
  if (error) throw new Error("Bereich der Betriebe konnte nicht bestimmt werden");
  return { kind: config.isDemo ? "demo" : "production", demoIds: (data ?? []).map((b) => b.id) };
}

type Filterable<Q> = { in(column: string, values: readonly string[]): Q; not(column: string, operator: string, value: string): Q };

/** Begrenzt eine Abfrage auf den Bereich (Spalte mit der Betriebs-ID; bei `businesses` selbst: "id"). */
export function scoped<Q extends Filterable<Q>>(query: Q, scope: BusinessScope | null | undefined, column = "business_id"): Q {
  if (!scope) return query;
  if (scope.kind === "demo") return query.in(column, scope.demoIds.length ? scope.demoIds : [NONE]);
  return scope.demoIds.length ? query.not(column, "in", `(${scope.demoIds.join(",")})`) : query;
}

/** Gehört dieser Betrieb in den Bereich? */
export function inScope(scope: BusinessScope | null | undefined, businessId: string): boolean {
  if (!scope) return true;
  const demo = scope.demoIds.includes(businessId);
  return scope.kind === "demo" ? demo : !demo;
}
