import "server-only";
import { randomBytes } from "node:crypto";
import type { Db } from "@/server/supabase/clients";

/** Leere Wissens-Bausteine – werden im Onboarding ausgefüllt. */
export const KNOWLEDGE_TEMPLATE: { key: string; title: string; placeholder: string }[] = [
  { key: "opening_hours", title: "Öffnungszeiten", placeholder: "z. B. Mo–Fr 6–23 Uhr, Sa/So 8–20 Uhr" },
  { key: "address", title: "Adresse & Anfahrt", placeholder: "Straße, PLZ Ort, Parken, ÖPNV" },
  { key: "services", title: "Leistungen", placeholder: "Probetraining (30 Min., kostenlos), Kurse, Personal Training …" },
  { key: "pricing", title: "Tarife", placeholder: "Tarife mit Preis, Laufzeit, Startgebühr" },
  { key: "booking_rules", title: "Buchungsregeln", placeholder: "Vorlauf, ein Probetraining pro Person …" },
  { key: "what_to_bring", title: "Was mitbringen?", placeholder: "Sportkleidung, Hallenschuhe, Handtuch …" },
  { key: "handoff_rules", title: "Übergabe an das Team", placeholder: "Kündigung, Zahlung, Beschwerden, Gesundheit …" },
];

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
 * Legt ein neues Studio mit Inhaber·in, Grundeinstellungen und Probe-Abo an.
 * Aufruf nur serverseitig (Service-Client) für eine verifizierte Nutzersitzung.
 * Weitere Studios derselben Person landen im selben Abrechnungskonto (Ketten-Rabatt).
 */
export async function createBusinessForUser(
  db: Db,
  input: { userId: string; displayName: string; businessName: string; planCode: string },
): Promise<{ ok: true; businessId: string } | { ok: false; error: string }> {
  const { count } = await db
    .from("staff_memberships")
    .select("id", { count: "exact", head: true })
    .eq("user_id", input.userId)
    .eq("role", "owner");
  if ((count ?? 0) >= MAX_BUSINESSES_PER_OWNER) return { ok: false, error: `Höchstens ${MAX_BUSINESSES_PER_OWNER} Studios je Konto.` };

  const { data: plan } = await db.from("plans").select("code").eq("code", input.planCode).eq("active", true).maybeSingle();
  if (!plan) return { ok: false, error: "Unbekannter Tarif." };

  const { data: business, error } = await db
    .from("businesses")
    .insert({ name: input.businessName, slug: slugify(input.businessName) })
    .select("id")
    .single();
  if (error || !business) return { ok: false, error: "Studio konnte nicht angelegt werden." };
  const businessId = business.id;

  try {
    const must = async (p: PromiseLike<{ error: unknown }>) => {
      const r = await p;
      if (r.error) throw new Error("Anlage fehlgeschlagen");
    };
    await must(db.from("staff_memberships").insert({ business_id: businessId, user_id: input.userId, role: "owner", display_name: input.displayName }));
    await must(
      db.from("knowledge_items").insert(KNOWLEDGE_TEMPLATE.map((k, i) => ({ business_id: businessId, key: k.key, title: k.title, content: "", sort: i }))),
    );
    await must(
      db.from("services").insert([
        { business_id: businessId, code: "probetraining", name: "Probetraining", duration_minutes: 30 },
        { business_id: businessId, code: "trainingsberatung", name: "Trainingsberatung", duration_minutes: 30 },
      ]),
    );
    // Standard-Kalender: ein Team-Kalender Mo–Fr 10–18 Uhr (anpassbar)
    const { data: trainer } = await db.from("trainers").insert({ business_id: businessId, name: "Team", color: "emerald" }).select("id").single();
    if (trainer) {
      await must(
        db.from("trainer_availability").insert([1, 2, 3, 4, 5].map((weekday) => ({ business_id: businessId, trainer_id: trainer.id, weekday, start_time: "10:00", end_time: "18:00" }))),
      );
    }

    let { data: account } = await db.from("billing_accounts").select("id").eq("owner_user_id", input.userId).order("created_at").limit(1).maybeSingle();
    if (!account) {
      const created = await db.from("billing_accounts").insert({ name: input.businessName, owner_user_id: input.userId }).select("id").single();
      account = created.data;
    }
    await must(db.from("business_subscriptions").insert({ business_id: businessId, billing_account_id: account?.id ?? null, plan_code: plan.code, status: "trialing" }));
    await db.from("audit_events").insert({ business_id: businessId, actor_type: "staff", actor_user_id: input.userId, action: "business.created", details: { plan: plan.code } });
    return { ok: true, businessId };
  } catch {
    await db.from("businesses").delete().eq("id", businessId);
    return { ok: false, error: "Studio konnte nicht vollständig angelegt werden." };
  }
}

/** Position des Studios innerhalb seines Abrechnungskontos (1 = erstes Studio, ab 2 Ketten-Rabatt). */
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
