import { createDepositForBooking } from "@/server/billing/deposits";
import { getStripe } from "@/server/billing/stripe";
import { log } from "@/server/log";
import "server-only";
import type { SlotOffer } from "@/assistant/types";
import { TIME_OF_DAY_WINDOWS } from "@/domain/date-hints";
import { isAffirmative } from "@/domain/intents";
import { computeSlots, pickSuggestions } from "@/domain/slots";
import { WAITLIST_HOLD_MS, waitlistPeriodLabel } from "@/domain/waitlist";
import { formatStay, freeForStay, matchResourcesByText, stayInterval, validStayRange } from "@/domain/stays";
import { addDaysYmd, berlinToUtc, berlinYmd, formatSlotLong } from "@/lib/time";
import { getCrmProvider } from "@/server/crm";
import type { HandlerMap } from ".";

const MAX_RANGE_DAYS = 14;
const OFFER_TTL_MS = 2 * 60 * 60 * 1000;

export const bookingHandlers: HandlerMap = {
  async find_availability(ctx, args) {
    const today = berlinYmd(ctx.now);
    const from = args.date_from < today ? today : args.date_from;
    let to = args.date_to < from ? from : args.date_to;
    if (from > addDaysYmd(today, 90)) return { result: { error: "Datum zu weit in der Zukunft" } };
    if (to > addDaysYmd(from, MAX_RANGE_DAYS)) to = addDaysYmd(from, MAX_RANGE_DAYS);

    const scheduling = (await getCrmProvider(ctx.db, ctx.config, ctx.businessId)).scheduling;
    const [service, resources, leadMinutes] = await Promise.all([
      scheduling.getService(ctx.businessId, args.service),
      scheduling.getResources(ctx.businessId),
      scheduling.getBookingLeadMinutes(ctx.businessId),
    ]);
    if (!service || !resources.length) return { result: { error: "Leistung derzeit nicht buchbar" } };
    const party = args.party_size ?? ctx.state.bookingParty ?? 1;
    if (party > service.maxParty) {
      return { result: { error: `Online höchstens ${service.maxParty} Personen – größere Gruppen übernimmt das Team`, max_party: service.maxParty } };
    }

    let resourceIds = resources.map((t) => t.id);
    if (args.resource_name) {
      const wanted = args.resource_name.trim().toLowerCase();
      const match = resources.filter((t) => t.name.toLowerCase().includes(wanted) || wanted.includes(t.name.toLowerCase().split(" ")[0]));
      if (match.length === 0) return { result: { error: "Nicht gefunden", resources: resources.map((t) => t.name) } };
      resourceIds = match.map((t) => t.id);
    }

    const { rules, busy } = await scheduling.getAvailability(
      ctx.businessId,
      resourceIds,
      berlinToUtc(from, "00:00"),
      berlinToUtc(addDaysYmd(to, 1), "00:00"),
    );

    const slots = computeSlots({
      rules,
      busy,
      durationMinutes: service.durationMinutes,
      dateFrom: from,
      dateTo: to,
      now: ctx.now,
      leadMinutes,
      resourceIds,
      capacities: new Map(resources.map((r) => [r.id, { capacity: r.capacity, shared: r.shared }])),
      partySize: party,
      window: args.time_of_day === "any" ? undefined : TIME_OF_DAY_WINDOWS[args.time_of_day],
    });
    const picked = pickSuggestions(slots, 3, args.around);
    const names = new Map(resources.map((t) => [t.id, t.name]));
    const offers: SlotOffer[] = picked.map((s, i) => ({
      slotId: `S${i + 1}`,
      resourceId: s.resourceId,
      serviceId: service.id,
      startsAt: s.startsAt.toISOString(),
      endsAt: s.endsAt.toISOString(),
      label: formatSlotLong(s.startsAt),
      resourceName: names.get(s.resourceId) ?? "",
      serviceName: service.name,
      partySize: party,
    }));
    // Nichts frei: Den Wunsch merken – nur dafür darf danach ein Eintrag in die Warteliste entstehen
    const nothingFree = offers.length === 0 && to >= today;
    ctx.state = {
      ...ctx.state,
      bookingService: args.service,
      bookingParty: party,
      offers,
      offersCreatedAt: ctx.now.toISOString(),
      pendingSlotId: undefined,
      waitlistWish: nothingFree ? { service: args.service, from, to, timeOfDay: args.time_of_day, party } : undefined,
    };
    if (nothingFree) ctx.fresh = { ...ctx.fresh, waitlist: true };
    return {
      result: {
        service: service.name,
        searched: { from, to, time_of_day: args.time_of_day, party_size: party },
        slots: offers.map((o) => ({ slot_id: o.slotId, label: o.label, resource: o.resourceName })),
        ...(nothingFree ? { waitlist_possible: true, period: waitlistPeriodLabel(from, to, args.time_of_day) } : {}),
      },
    };
  },

  async join_waitlist(ctx) {
    const wish = ctx.state.waitlistWish;
    if (!wish) return { result: { status: "invalid", error: "Erst nach einer erfolglosen Terminsuche möglich" } };
    if (!isAffirmative(ctx.customerText)) {
      return { result: { status: "invalid", error: "Ausdrückliche Zustimmung des Kunden fehlt – bitte nachfragen" } };
    }
    const scheduling = (await getCrmProvider(ctx.db, ctx.config, ctx.businessId)).scheduling;
    const service = await scheduling.getService(ctx.businessId, wish.service);
    if (!service) return { result: { status: "invalid", error: "Leistung derzeit nicht buchbar" } };
    const { data, error } = await ctx.db.rpc("join_waitlist", {
      p_business_id: ctx.businessId,
      p_contact_id: ctx.contactId,
      p_conversation_id: ctx.conversationId,
      p_service_id: service.id,
      p_date_from: wish.from,
      p_date_to: wish.to,
      p_time_of_day: wish.timeOfDay,
      p_party_size: wish.party,
    });
    if (error) return { result: { status: "error" } };
    ctx.state = { bookingService: ctx.state.bookingService };
    return { result: { status: data, service: service.name, period: waitlistPeriodLabel(wish.from, wish.to, wish.timeOfDay), hold_hours: WAITLIST_HOLD_MS / 3_600_000 } };
  },

  /**
   * Stay-Modell: freie Einheiten für einen Zeitraum. Jede Einheit ist ein Vorschlag (S1–S3) –
   * Auswahl und Buchung laufen danach wie bei Terminen über select_slot und create_booking.
   */
  async find_stay(ctx, args) {
    const today = berlinYmd(ctx.now);
    const scheduling = (await getCrmProvider(ctx.db, ctx.config, ctx.businessId)).scheduling;
    const [resources, { data: services }] = await Promise.all([
      scheduling.getResources(ctx.businessId),
      ctx.db.from("services").select("id, name, code").eq("business_id", ctx.businessId).eq("active", true).order("sort").order("name").limit(1),
    ]);
    const service = services?.[0];
    if (!service || !resources.length || !scheduling.bookStay) return { result: { error: "Derzeit nicht online buchbar" } };

    const party = args.party_size ?? ctx.state.bookingParty ?? 1;
    let candidates = resources;
    if (args.resource_name) {
      // „Doppelzimmer“ passt zu „Zimmer 102 (Doppel)“ – über die unterscheidenden Wörter der Einheiten
      const match = matchResourcesByText(resources, args.resource_name);
      if (match.length) candidates = match;
    }
    const fits = candidates.filter((r) => party <= r.capacity);
    if (!fits.length) {
      const max = Math.max(...candidates.map((r) => r.capacity));
      return { result: { error: `Höchstens ${max} Personen je Einheit – größere Gruppen übernimmt das Team`, max_party: max } };
    }
    // Zeitraum gegen die Art der ersten passenden Einheit prüfen (ein Betrieb mischt Nächte und Tagesmiete nicht)
    const range = validStayRange(fits[0].kind, args.date_from, args.date_to, today);
    if (range === "past") return { result: { error: "Der Zeitraum liegt in der Vergangenheit" } };
    if (range === "order") return { result: { error: "Das Ende muss nach dem Beginn liegen (mindestens eine Nacht)" } };
    if (range === "too_long") return { result: { error: "Online höchstens 30 Nächte und bis zu einem Jahr im Voraus – längere Zeiträume übernimmt das Team" } };

    const span = stayInterval(fits[0].kind, args.date_from, args.date_to);
    const { busy } = await scheduling.getAvailability(ctx.businessId, fits.map((r) => r.id), span.startsAt, span.endsAt);
    const free = freeForStay(fits, busy, args.date_from, args.date_to, party).slice(0, 3);
    const offers: SlotOffer[] = free.map((r, i) => {
      const iv = stayInterval(r.kind, args.date_from, args.date_to);
      return {
        slotId: `S${i + 1}`,
        resourceId: r.id,
        serviceId: service.id,
        startsAt: iv.startsAt.toISOString(),
        endsAt: iv.endsAt.toISOString(),
        label: formatStay(r.kind, args.date_from, args.date_to),
        resourceName: r.name,
        serviceName: service.name,
        partySize: party,
        stay: { from: args.date_from, to: args.date_to },
      };
    });
    ctx.state = { ...ctx.state, bookingService: service.code, bookingParty: party, offers, offersCreatedAt: ctx.now.toISOString(), pendingSlotId: undefined };
    return {
      result: {
        stay: true,
        period: formatStay(fits[0].kind, args.date_from, args.date_to),
        party_size: party,
        options: offers.map((o) => ({ slot_id: o.slotId, resource: o.resourceName })),
      },
    };
  },

  async select_slot(ctx, { slot_id }) {
    const offer = validOffer(ctx.state.offers, ctx.state.offersCreatedAt, ctx.now, slot_id);
    if (!offer) return { result: { error: "Vorschlag nicht (mehr) gültig – bitte neue Termine suchen" } };
    ctx.state = { ...ctx.state, pendingSlotId: slot_id };
    ctx.fresh = { ...ctx.fresh, slot: true };
    if (offer.stay) {
      return { result: { slot_id, stay: true, label: offer.label, resource: offer.resourceName, service: offer.serviceName, party_size: offer.partySize ?? 1 } };
    }
    const minutes = Math.round((new Date(offer.endsAt).getTime() - new Date(offer.startsAt).getTime()) / 60_000);
    return {
      result: { slot_id, label: offer.label, resource: offer.resourceName, service: offer.serviceName, duration_minutes: minutes, party_size: offer.partySize ?? 1 },
    };
  },

  async create_booking(ctx, { slot_id }) {
    // Serverseitige Bedingungen: Termin wurde vorgemerkt UND der Kunde hat in dieser Nachricht zugestimmt
    if (ctx.state.pendingSlotId !== slot_id) {
      return { result: { status: "invalid", error: "Termin muss zuerst ausgewählt und bestätigt werden" } };
    }
    if (!isAffirmative(ctx.customerText)) {
      return { result: { status: "invalid", error: "Ausdrückliche Bestätigung des Kunden fehlt – bitte nachfragen" } };
    }
    const offer = validOffer(ctx.state.offers, ctx.state.offersCreatedAt, ctx.now, slot_id);
    if (!offer) return { result: { status: "invalid", error: "Vorschlag abgelaufen – bitte neue Termine suchen" } };

    const scheduling = (await getCrmProvider(ctx.db, ctx.config, ctx.businessId)).scheduling;
    const base = {
      businessId: ctx.businessId,
      contactId: ctx.contactId,
      conversationId: ctx.conversationId,
      resourceId: offer.resourceId,
      serviceId: offer.serviceId,
      partySize: offer.partySize ?? 1,
      idempotencyKey: `conv:${ctx.conversationId}:${offer.resourceId}:${offer.startsAt}`,
      createdBy: "assistant" as const,
    };
    const { status, bookingId } = offer.stay
      ? scheduling.bookStay
        ? await scheduling.bookStay({ ...base, from: offer.stay.from, to: offer.stay.to })
        : { status: "error" as const, bookingId: undefined }
      : await scheduling.book({ ...base, startsAt: offer.startsAt });
    // Umbuchung: Die alte Buchung wird erst abgesagt, wenn die neue sicher steht
    let moved: { from: string; ok: boolean } | undefined;
    if (status === "booked" || status === "already_booked") {
      const old = ctx.state.rescheduleRef ? ctx.state.myBookings?.find((b) => b.ref === ctx.state.rescheduleRef) : undefined;
      if (old) {
        const { data } = await ctx.db.rpc("customer_cancel_booking", {
          p_business_id: ctx.businessId,
          p_contact_id: ctx.contactId,
          p_booking_id: old.bookingId,
          p_reason: "rescheduled",
        });
        moved = { from: old.label, ok: data === "cancelled" || data === "already_cancelled" };
      }
      // Bewertungsbitte nur mit Einwilligung: einmal fragen, wenn noch nichts entschieden und nicht abgemeldet
      if (ctx.reviewRequests && status === "booked") {
        const { data: perms } = await ctx.db
          .from("communication_permissions")
          .select("kind, status")
          .eq("business_id", ctx.businessId)
          .eq("contact_id", ctx.contactId)
          .in("kind", ["review", "followup"]);
        const decided = perms?.some((p) => p.kind === "review");
        const optedOut = perms?.some((p) => p.kind === "followup" && p.status === "revoked");
        if (!decided && !optedOut) ctx.postReply = { text: ctx.texts.reviewConsentQuestion, awaiting: "review_consent" };
      }
      ctx.state = { bookingService: ctx.state.bookingService };
    } else if (status === "conflict" || status === "too_soon" || status === "outside_hours") {
      ctx.state = { bookingService: ctx.state.bookingService };
    }
    // Anzahlung: Der Betrieb verlangt sie für diese Leistung → Zahlungslink als eigene Nachricht (vom Server, nie vom Modell)
    let deposit: { amount: string; until: string } | undefined;
    if (status === "booked" && bookingId) {
      try {
        const offerLink = await createDepositForBooking(ctx.db, ctx.stripe === undefined ? getStripe(ctx.config) : ctx.stripe, ctx.config, {
          businessId: ctx.businessId,
          bookingId,
          serviceId: offer.serviceId,
          now: ctx.now,
          label: offer.label,
        });
        if (offerLink && (await ctx.appendAssistant(ctx.texts.depositLink(offerLink.url, offerLink.amount, offerLink.until), { kind: "deposit_link" }))) {
          deposit = { amount: offerLink.amount, until: offerLink.until };
        }
      } catch (e) {
        // Die Buchung steht; ohne Zahlungslink sieht das Team den Hinweis im Protokoll
        await ctx.db.from("audit_events").insert({ business_id: ctx.businessId, actor_type: "system", action: "booking.deposit_failed", entity_type: "booking", entity_id: bookingId });
        log.warn("payments.deposit_failed", { error: e instanceof Error ? e : new Error("unbekannt") });
      }
    }
    return {
      result: {
        status: status === "too_soon" || status === "outside_hours" ? "conflict" : status,
        ...(offer.stay ? { stay: true } : {}),
        label: offer.label,
        resource: offer.resourceName,
        service: offer.serviceName,
        party_size: offer.partySize ?? 1,
        ...(moved ? { rescheduled_from: moved.from, old_booking_cancelled: moved.ok } : {}),
        ...(deposit ? { deposit: { amount: deposit.amount, until: deposit.until, link_sent: true } } : {}),
      },
    };
  },
};

function validOffer(offers: SlotOffer[] | undefined, createdAt: string | undefined, now: Date, slotId: string) {
  if (!offers || !createdAt) return undefined;
  if (now.getTime() - new Date(createdAt).getTime() > OFFER_TTL_MS) return undefined;
  return offers.find((o) => o.slotId === slotId);
}
