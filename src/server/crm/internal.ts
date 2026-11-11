import "server-only";
import { createSupabaseSchedulingProvider } from "@/server/scheduling/provider";
import type { AppConfig } from "@/server/config";
import type { Db } from "@/server/supabase/clients";
import { maskPhone, type CrmContact, type CrmProvider } from "./types";

/** Eigener Kalender und Kontakte in Supabase (Prototyp-Daten). Besuche werden hier nicht erfasst. */
export function createInternalCrm(db: Db, config?: AppConfig): CrmProvider {
  const toContact = (c: { id: string; display_name: string; lifecycle: string; source: string; phone: string | null }): CrmContact => ({
    id: c.id,
    name: c.display_name,
    lifecycle: c.lifecycle === "member" ? "member" : c.lifecycle === "lead" ? "lead" : "unknown",
    source: c.source,
    phoneMasked: maskPhone(c.phone),
  });

  return {
    name: "internal",
    simulated: false,
    scheduling: createSupabaseSchedulingProvider(db, config),

    async findContacts(businessId, query, limit = 10) {
      const q = query.trim().replace(/[%_,()]/g, " ").slice(0, 60);
      let req = db
        .from("contacts")
        .select("id, display_name, lifecycle, source, phone")
        .eq("business_id", businessId)
        .is("anonymized_at", null)
        .order("updated_at", { ascending: false })
        .limit(Math.min(Math.max(limit, 1), 25));
      if (q) req = /^\+?\d{4,}$/.test(q.replace(/\s/g, "")) ? req.eq("phone", q.replace(/\s/g, "")) : req.ilike("display_name", `%${q}%`);
      const { data } = await req;
      return (data ?? []).map(toContact);
    },

    async getContact(businessId, contactId) {
      const [{ data: c }, { data: flow }, { data: appts }] = await Promise.all([
        db.from("contacts").select("id, display_name, lifecycle, source, phone").eq("business_id", businessId).eq("id", contactId).maybeSingle(),
        db.from("membership_flows").select("status").eq("business_id", businessId).eq("contact_id", contactId).maybeSingle(),
        db
          .from("bookings")
          .select("id, starts_at, ends_at, status, services(name), resources(name)")
          .eq("business_id", businessId)
          .eq("contact_id", contactId)
          .gte("starts_at", new Date().toISOString())
          .order("starts_at")
          .limit(10),
      ]);
      if (!c) return null;
      return {
        ...toContact(c),
        membershipStatus: (flow?.status as "not_sent" | "sent" | "completed" | "unknown" | undefined) ?? "not_sent",
        lastVisitAt: null,
        visitsLast90Days: null,
        upcomingBookings: (appts ?? []).map((a) => ({
          id: a.id,
          startsAt: a.starts_at,
          endsAt: a.ends_at,
          status: a.status,
          service: a.services?.name ?? "",
          resource: a.resources?.name ?? "",
        })),
      };
    },

    async listVisits() {
      // Check-ins kennt nur die Buchungssoftware (z. B. Magicline)
      return null;
    },
  };
}
