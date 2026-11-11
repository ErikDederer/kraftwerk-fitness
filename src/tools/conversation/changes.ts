import "server-only";
import type { BookingRef } from "@/assistant/types";
import { bookingLabel } from "@/domain/booking-label";
import { isAffirmative } from "@/domain/intents";
import type { HandlerMap } from ".";

/**
 * Absage und Umbuchung im Chat. Die Assistentin sieht nur die kommenden Buchungen DIESES Kontakts
 * (Betrieb und Kontakt aus dem Serverkontext) und arbeitet mit Kennungen B1–B3, die der Server vergibt.
 * Abgesagt wird nur nach Vormerkung UND ausdrücklicher Zustimmung in der aktuellen Nachricht.
 */
export const changeHandlers: HandlerMap = {
  async get_my_bookings(ctx, { intent }) {
    const { data, error } = await ctx.db
      .from("bookings")
      .select("id, kind, starts_at, ends_at, party_size, resources(name, kind), services(name, code)")
      .eq("business_id", ctx.businessId)
      .eq("contact_id", ctx.contactId)
      .eq("status", "confirmed")
      .gt("starts_at", ctx.now.toISOString())
      .order("starts_at")
      .limit(3);
    if (error) return { result: { error: "Buchungen derzeit nicht abrufbar" } };
    const myBookings: BookingRef[] = (data ?? []).map((b, i) => ({
      ref: `B${i + 1}`,
      bookingId: b.id,
      label: bookingLabel(b, b.resources?.kind ?? ""),
      resourceName: b.resources?.name ?? "",
      serviceName: b.services?.name ?? "",
      ...(b.services?.code ? { serviceCode: b.services.code } : {}),
      partySize: b.party_size,
      ...(b.kind === "stay" ? { stay: true } : {}),
    }));
    ctx.state = { ...ctx.state, myBookings, bookingIntent: intent, pendingBookingRef: undefined, rescheduleRef: undefined };
    return {
      result: {
        intent,
        bookings: myBookings.map((b) => ({ booking_ref: b.ref, label: b.label, service: b.serviceName, resource: b.resourceName })),
      },
    };
  },

  async select_booking(ctx, { booking_ref, intent }) {
    const booking = ctx.state.myBookings?.find((b) => b.ref === booking_ref);
    if (!booking) return { result: { error: "Buchung nicht gefunden – bitte zuerst get_my_bookings aufrufen" } };
    const details = { booking_ref, intent, label: booking.label, service: booking.serviceName, resource: booking.resourceName, ...(booking.stay ? { stay: true } : {}) };
    if (intent === "cancel") {
      ctx.state = { ...ctx.state, bookingIntent: "cancel", pendingBookingRef: booking_ref, rescheduleRef: undefined };
      ctx.fresh = { ...ctx.fresh, booking: true };
      return { result: details };
    }
    // Verschieben: neue Suche mit derselben Leistung und Personenzahl; die alte Buchung bleibt bis zur neuen bestehen
    ctx.state = {
      ...ctx.state,
      bookingIntent: "reschedule",
      rescheduleRef: booking_ref,
      pendingBookingRef: undefined,
      offers: undefined,
      pendingSlotId: undefined,
      ...(booking.serviceCode ? { bookingService: booking.serviceCode } : {}),
      ...(booking.partySize ? { bookingParty: booking.partySize } : {}),
    };
    return { result: details };
  },

  async cancel_booking(ctx, { booking_ref }) {
    if (ctx.state.pendingBookingRef !== booking_ref) {
      return { result: { status: "invalid", error: "Buchung muss zuerst mit select_booking vorgemerkt und bestätigt werden" } };
    }
    if (!isAffirmative(ctx.customerText)) {
      return { result: { status: "invalid", error: "Ausdrückliche Bestätigung des Kunden fehlt – bitte nachfragen" } };
    }
    const booking = ctx.state.myBookings?.find((b) => b.ref === booking_ref);
    if (!booking) return { result: { status: "invalid", error: "Buchung nicht gefunden" } };
    const { data, error } = await ctx.db.rpc("customer_cancel_booking", {
      p_business_id: ctx.businessId,
      p_contact_id: ctx.contactId,
      p_booking_id: booking.bookingId,
    });
    if (error) return { result: { status: "error" } };
    ctx.state = { bookingService: ctx.state.bookingService };
    return {
      result: {
        status: data === "already_cancelled" ? "cancelled" : data,
        label: booking.label,
        service: booking.serviceName,
        resource: booking.resourceName,
        ...(booking.stay ? { stay: true } : {}),
      },
    };
  },
};
