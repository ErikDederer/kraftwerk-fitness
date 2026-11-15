import "server-only";
import { randomBytes } from "node:crypto";
import type { Db } from "@/server/supabase/clients";
import { fillTemplate, questionnaireFor } from "@/domain/branches";
import { getBranchPackage } from "@/server/branches";

export function slugify(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 38);
  const suffix = randomBytes(3).toString("hex");
  return `${base || "betrieb"}-${suffix}`;
}

export const MAX_BUSINESSES_PER_OWNER = 10;

/**
 * Legt einen neuen Betrieb mit Inhaber·in, Grundeinstellungen und Probe-Abo an.
 * Aufruf nur serverseitig (Service-Client) für eine verifizierte Nutzersitzung.
 * Weitere Betriebe derselben Person landen im selben Abrechnungskonto (Ketten-Rabatt).
 */
export async function createBusinessForUser(
  db: Db,
  input: { userId: string; displayName: string; businessName: string; planCode: string; branchCode: string; isDemo?: boolean },
): Promise<{ ok: true; businessId: string } | { ok: false; error: string }> {
  const { count } = await db
    .from("staff_memberships")
    .select("id", { count: "exact", head: true })
    .eq("user_id", input.userId)
    .eq("role", "owner");
  if ((count ?? 0) >= MAX_BUSINESSES_PER_OWNER) return { ok: false, error: `Höchstens ${MAX_BUSINESSES_PER_OWNER} Betriebe je Konto.` };

  const pkg = await getBranchPackage(db, input.branchCode);
  if (pkg.code !== input.branchCode) return { ok: false, error: "Bitte wähle aus, was für ein Betrieb du bist." };

  const { data: plan } = await db.from("plans").select("code").eq("code", input.planCode).eq("active", true).maybeSingle();
  if (!plan) return { ok: false, error: "Unbekannter Tarif." };

  const { data: business, error } = await db
    .from("businesses")
    .insert({ name: input.businessName, slug: slugify(input.businessName), branch_code: pkg.code, is_demo: input.isDemo === true })
    .select("id")
    .single();
  if (error || !business) return { ok: false, error: "Der Betrieb konnte nicht angelegt werden." };
  const businessId = business.id;

  try {
    const must = async (p: PromiseLike<{ error: unknown }>) => {
      const r = await p;
      if (r.error) throw new Error("Anlage fehlgeschlagen");
    };
    await must(db.from("staff_memberships").insert({ business_id: businessId, user_id: input.userId, role: "owner", display_name: input.displayName }));
    // Wissen: Fragebogen des Branchenpakets (leer, wird im Onboarding ausgefüllt)
    await must(
      db.from("knowledge_items").insert(
        questionnaireFor(pkg).map((q, i) => ({ business_id: businessId, key: q.key, title: q.title, content: "", sort: i })),
      ),
    );
    if (pkg.services.length) {
      await must(
        db.from("services").insert(
          pkg.services.map((s, i) => ({ business_id: businessId, code: s.code, name: s.name, duration_minutes: s.duration_minutes, max_party: s.capacity ?? 1, sort: i })),
        ),
      );
    }
    // Startressourcen mit Standardzeiten Mo–Fr 10–18 Uhr (anpassbar); Lead-Pakete haben keinen Kalender
    if (pkg.booking_model !== "lead") {
      const resources = pkg.resources.length ? pkg.resources : [{ name: "Team", kind: "staff" as const, capacity: 1, shared: false }];
      const colors = ["emerald", "sky", "violet", "amber", "rose"];
      const { data: created } = await db
        .from("resources")
        .insert(
          resources.map((r, i) => ({ business_id: businessId, name: r.name, color: colors[i % colors.length], kind: r.kind, capacity: r.capacity, shared: r.shared, sort: i })),
        )
        .select("id");
      if (created?.length) {
        await must(
          db.from("availability").insert(
            created.flatMap((t) => [1, 2, 3, 4, 5].map((weekday) => ({ business_id: businessId, resource_id: t.id, weekday, start_time: "10:00", end_time: "18:00" }))),
          ),
        );
      }
    }
    // Vorlage „Zurückholen“ als Entwurf (muss vor dem Versand freigegeben werden)
    await must(
      db.from("message_templates").insert({
        business_id: businessId,
        name: "zurueckholen",
        category: "marketing",
        status: "draft",
        body: fillTemplate(pkg.templates.winback, { business: input.businessName }),
      }),
    );

    let { data: account } = await db.from("billing_accounts").select("id").eq("owner_user_id", input.userId).order("created_at").limit(1).maybeSingle();
    if (!account) {
      const created = await db.from("billing_accounts").insert({ name: input.businessName, owner_user_id: input.userId }).select("id").single();
      account = created.data;
    }
    await must(db.from("business_subscriptions").insert({ business_id: businessId, billing_account_id: account?.id ?? null, plan_code: plan.code, status: "trialing" }));
    await db.from("audit_events").insert({ business_id: businessId, actor_type: "staff", actor_user_id: input.userId, action: "business.created", details: { plan: plan.code, branch: pkg.code } });
    return { ok: true, businessId };
  } catch {
    await db.from("businesses").delete().eq("id", businessId);
    return { ok: false, error: "Der Betrieb konnte nicht vollständig angelegt werden." };
  }
}

/** Position des Betriebs innerhalb seines Abrechnungskontos (1 = erster Betrieb, ab 2 Ketten-Rabatt). */
export async function chainPosition(db: Db, businessId: string): Promise<number> {
  const { data: sub } = await db.from("business_subscriptions").select("billing_account_id, created_at").eq("business_id", businessId).single();
  if (!sub?.billing_account_id) return 1;
  const { count } = await db
    .from("business_subscriptions")
    .select("business_id", { count: "exact", head: true })
    .eq("billing_account_id", sub.billing_account_id)
    .neq("status", "canceled")
    .lt("created_at", sub.created_at);
  return (count ?? 0) + 1;
}
