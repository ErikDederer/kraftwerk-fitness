import "server-only";
import type { AvailabilityRule, BusyInterval } from "@/domain/slots";
import { externalBusy } from "@/server/calendar";
import type { AppConfig } from "@/server/config";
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
  resourceId: string;
  serviceId: string;
  startsAt: string;
  /** Personenzahl (Standard 1) */
  partySize?: number;
  idempotencyKey: string;
  createdBy: "assistant" | "staff";
};

/** Aufenthalt/Miete über Kalendertage (Stay-Modell) */
export type StayRequest = Omit<BookingRequest, "startsAt"> & { from: string; to: string };

export type BookingStatus = "too_long" | "booked" | "already_booked" | "conflict" | "too_soon" | "outside_hours" | "too_many" | "invalid" | "idempotency_mismatch" | "error";

export type ResourceInfo = { id: string; name: string; kind: string; capacity: number; shared: boolean };
export type ServiceInfo = { id: string; name: string; durationMinutes: number; maxParty: number };

export interface SchedulingProvider {
  readonly name: string;
  getService(businessId: string, code: string): Promise<ServiceInfo | null>;
  getResources(businessId: string): Promise<ResourceInfo[]>;
  getBookingLeadMinutes(businessId: string): Promise<number>;
  /** `now` bestimmt, welche Reservierungen der Warteliste noch gelten (Standard: jetzt). */
  getAvailability(businessId: string, resourceIds: string[], from: Date, to: Date, now?: Date): Promise<{ rules: AvailabilityRule[]; busy: BusyInterval[] }>;
  book(request: BookingRequest): Promise<{ status: BookingStatus; bookingId?: string }>;
  /** Nur Terminquellen mit Stay-Modell; fehlt die Methode, bucht die Assistentin keine Aufenthalte. */
  bookStay?(request: StayRequest): Promise<{ status: BookingStatus; bookingId?: string }>;
}

/** Supabase als Terminquelle (Service-Client; jede Abfrage auf businessId begrenzt). */
export function createSupabaseSchedulingProvider(db: Db, config?: AppConfig): SchedulingProvider {
  return {
    name: "supabase",
    async getService(businessId, code) {
      const { data } = await db
        .from("services")
        .select("id, name, duration_minutes, max_party")
        .eq("business_id", businessId)
        .eq("code", code)
        .eq("active", true)
        .maybeSingle();
      return data ? { id: data.id, name: data.name, durationMinutes: data.duration_minutes, maxParty: data.max_party } : null;
    },
    async getResources(businessId) {
      const { data } = await db
        .from("resources")
        .select("id, name, kind, capacity, shared")
        .eq("business_id", businessId)
        .eq("active", true)
        .order("sort")
        .order("name");
      return data ?? [];
    },
    async getBookingLeadMinutes(businessId) {
      const { data } = await db.from("businesses").select("booking_lead_minutes").eq("id", businessId).single();
      return data?.booking_lead_minutes ?? 120;
    },
    async getAvailability(businessId, resourceIds, from, to, now = new Date()) {
      const [{ data: rules }, { data: busy }, { data: holds }] = await Promise.all([
        db.from("availability").select("resource_id, weekday, start_time, end_time").eq("business_id", businessId).in("resource_id", resourceIds),
        db
          .from("bookings")
          .select("resource_id, starts_at, ends_at, party_size")
          .eq("business_id", businessId)
          .eq("status", "confirmed")
          .eq("is_test", false)
          .in("resource_id", resourceIds)
          .lt("starts_at", to.toISOString())
          .gt("ends_at", from.toISOString()),
        // Plätze, die gerade jemandem von der Warteliste angeboten sind, bleiben kurz reserviert
        db
          .from("waitlist_entries")
          .select("held_resource_id, held_starts_at, held_ends_at")
          .eq("business_id", businessId)
          .eq("status", "offered")
          .gt("hold_until", now.toISOString())
          .in("held_resource_id", resourceIds)
          .lt("held_starts_at", to.toISOString())
          .gt("held_ends_at", from.toISOString()),
      ]);
      const held = (holds ?? []).flatMap((h) =>
        h.held_resource_id && h.held_starts_at && h.held_ends_at
          ? [{ resourceId: h.held_resource_id, startsAt: new Date(h.held_starts_at), endsAt: new Date(h.held_ends_at), partySize: Number.MAX_SAFE_INTEGER }]
          : [],
      );
      const internal = (busy ?? []).map((b) => ({ resourceId: b.resource_id, startsAt: new Date(b.starts_at), endsAt: new Date(b.ends_at), partySize: b.party_size }));
      // Verbundener Kalender (Google/Microsoft): dort belegte Zeiten blockieren die Ressource(n) vollständig.
      // Gilt die Verbindung für eine bestimmte Ressource, nur diese – sonst alle (Ein-Personen-Betrieb).
      const external = config ? await externalBusy(db, config, businessId, from, to) : null;
      const blocked = (external?.busy ?? []).flatMap((b) =>
        resourceIds
          .filter((id) => !external?.resourceId || external.resourceId === id)
          .map((resourceId) => ({ resourceId, startsAt: b.start, endsAt: b.end, partySize: Number.MAX_SAFE_INTEGER })),
      );
      return {
        rules: (rules ?? []).map((r) => ({ resourceId: r.resource_id, weekday: r.weekday, start: r.start_time, end: r.end_time })),
        busy: [...internal, ...blocked, ...held],
      };
    },
    async book(r) {
      const { data, error } = await db.rpc("book_slot", {
        p_business_id: r.businessId,
        p_contact_id: r.contactId,
        p_conversation_id: r.conversationId as string,
        p_resource_id: r.resourceId,
        p_service_id: r.serviceId,
        p_starts_at: r.startsAt,
        p_party_size: r.partySize ?? 1,
        p_idempotency_key: r.idempotencyKey,
        p_created_by: r.createdBy,
      });
      if (error || !data?.[0]) return { status: "error" };
      return { status: data[0].status as BookingStatus, bookingId: data[0].booking_id ?? undefined };
    },
    async bookStay(r) {
      const { data, error } = await db.rpc("book_stay", {
        p_business_id: r.businessId,
        p_contact_id: r.contactId,
        p_conversation_id: r.conversationId as string,
        p_resource_id: r.resourceId,
        p_service_id: r.serviceId,
        p_from: r.from,
        p_to: r.to,
        p_party_size: r.partySize ?? 1,
        p_idempotency_key: r.idempotencyKey,
        p_created_by: r.createdBy,
      });
      if (error || !data?.[0]) return { status: "error" };
      return { status: data[0].status as BookingStatus, bookingId: data[0].booking_id ?? undefined };
    },
  };
}
