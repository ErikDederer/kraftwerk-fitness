import "server-only";
import type { AvailabilityRule, BusyInterval } from "@/domain/slots";
import type { Db } from "@/server/supabase/clients";

/**
 * Abstraktion der Terminquelle. Im Prototyp ist Supabase die führende Quelle.
 * Eine künftige Anbindung an die Buchungssoftware implementiert dieselbe Schnittstelle
 * (Verfügbarkeit lesen, atomar buchen mit Idempotenzschlüssel) – die Assistenz bleibt unverändert.
 */
export type BookingRequest = {
  businessId: string;
  contactId: string;
  conversationId: string | null;
  trainerId: string;
  serviceId: string;
  startsAt: string;
  idempotencyKey: string;
  createdBy: "assistant" | "staff";
};

export type BookingStatus = "booked" | "already_booked" | "conflict" | "too_soon" | "outside_hours" | "invalid" | "idempotency_mismatch" | "error";

export interface SchedulingProvider {
  readonly name: string;
  getService(businessId: string, code: string): Promise<{ id: string; name: string; durationMinutes: number } | null>;
  getTrainers(businessId: string): Promise<{ id: string; name: string }[]>;
  getBookingLeadMinutes(businessId: string): Promise<number>;
  getAvailability(businessId: string, trainerIds: string[], from: Date, to: Date): Promise<{ rules: AvailabilityRule[]; busy: BusyInterval[] }>;
  book(request: BookingRequest): Promise<{ status: BookingStatus; appointmentId?: string }>;
}

/** Supabase als Terminquelle (Service-Client; jede Abfrage auf businessId begrenzt). */
export function createSupabaseSchedulingProvider(db: Db): SchedulingProvider {
  return {
    name: "supabase",
    async getService(businessId, code) {
      const { data } = await db
        .from("services")
        .select("id, name, duration_minutes")
        .eq("business_id", businessId)
        .eq("code", code)
        .eq("active", true)
        .maybeSingle();
      return data ? { id: data.id, name: data.name, durationMinutes: data.duration_minutes } : null;
    },
    async getTrainers(businessId) {
      const { data } = await db.from("trainers").select("id, name").eq("business_id", businessId).eq("active", true);
      return data ?? [];
    },
    async getBookingLeadMinutes(businessId) {
      const { data } = await db.from("businesses").select("booking_lead_minutes").eq("id", businessId).single();
      return data?.booking_lead_minutes ?? 120;
    },
    async getAvailability(businessId, trainerIds, from, to) {
      const [{ data: rules }, { data: busy }] = await Promise.all([
        db.from("trainer_availability").select("trainer_id, weekday, start_time, end_time").eq("business_id", businessId).in("trainer_id", trainerIds),
        db
          .from("appointments")
          .select("trainer_id, starts_at, ends_at")
          .eq("business_id", businessId)
          .eq("status", "confirmed")
          .eq("is_test", false)
          .in("trainer_id", trainerIds)
          .lt("starts_at", to.toISOString())
          .gt("ends_at", from.toISOString()),
      ]);
      return {
        rules: (rules ?? []).map((r) => ({ trainerId: r.trainer_id, weekday: r.weekday, start: r.start_time, end: r.end_time })),
        busy: (busy ?? []).map((b) => ({ trainerId: b.trainer_id, startsAt: new Date(b.starts_at), endsAt: new Date(b.ends_at) })),
      };
    },
    async book(r) {
      const { data, error } = await db.rpc("book_appointment", {
        p_business_id: r.businessId,
        p_contact_id: r.contactId,
        p_conversation_id: r.conversationId as string,
        p_trainer_id: r.trainerId,
        p_service_id: r.serviceId,
        p_starts_at: r.startsAt,
        p_idempotency_key: r.idempotencyKey,
        p_created_by: r.createdBy,
      });
      if (error || !data?.[0]) return { status: "error" };
      return { status: data[0].status as BookingStatus, appointmentId: data[0].appointment_id ?? undefined };
    },
  };
}
