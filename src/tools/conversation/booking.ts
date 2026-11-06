import "server-only";
import type { SlotOffer } from "@/assistant/types";
import { TIME_OF_DAY_WINDOWS } from "@/domain/date-hints";
import { isAffirmative } from "@/domain/intents";
import { computeSlots, pickSuggestions } from "@/domain/slots";
import { addDaysYmd, berlinToUtc, berlinYmd, formatSlotLong } from "@/lib/time";
import { getCrmProvider } from "@/server/crm";
import type { HandlerMap } from ".";

const MAX_RANGE_DAYS = 14;
const OFFER_TTL_MS = 2 * 60 * 60 * 1000;

export const bookingHandlers: HandlerMap = {
  async get_available_slots(ctx, args) {
    const today = berlinYmd(ctx.now);
    const from = args.date_from < today ? today : args.date_from;
    let to = args.date_to < from ? from : args.date_to;
    if (from > addDaysYmd(today, 90)) return { result: { error: "Datum zu weit in der Zukunft" } };
    if (to > addDaysYmd(from, MAX_RANGE_DAYS)) to = addDaysYmd(from, MAX_RANGE_DAYS);

    const scheduling = (await getCrmProvider(ctx.db, ctx.config, ctx.businessId)).scheduling;
    const [service, trainers, leadMinutes] = await Promise.all([
      scheduling.getService(ctx.businessId, args.service),
      scheduling.getTrainers(ctx.businessId),
      scheduling.getBookingLeadMinutes(ctx.businessId),
    ]);
    if (!service || !trainers.length) return { result: { error: "Leistung derzeit nicht buchbar" } };

    let trainerIds = trainers.map((t) => t.id);
    if (args.trainer_name) {
      const wanted = args.trainer_name.trim().toLowerCase();
      const match = trainers.filter((t) => t.name.toLowerCase().includes(wanted) || wanted.includes(t.name.toLowerCase().split(" ")[0]));
      if (match.length === 0) return { result: { error: "Trainer·in nicht gefunden", trainers: trainers.map((t) => t.name) } };
      trainerIds = match.map((t) => t.id);
    }

    const { rules, busy } = await scheduling.getAvailability(
      ctx.businessId,
      trainerIds,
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
      trainerIds,
      window: args.time_of_day === "any" ? undefined : TIME_OF_DAY_WINDOWS[args.time_of_day],
    });
    const picked = pickSuggestions(slots, 3, args.around);
    const names = new Map(trainers.map((t) => [t.id, t.name]));
    const offers: SlotOffer[] = picked.map((s, i) => ({
      slotId: `S${i + 1}`,
      trainerId: s.trainerId,
      serviceId: service.id,
      startsAt: s.startsAt.toISOString(),
      endsAt: s.endsAt.toISOString(),
      label: formatSlotLong(s.startsAt),
      trainerName: names.get(s.trainerId) ?? "",
      serviceName: service.name,
    }));
    ctx.state = {
      ...ctx.state,
      bookingService: args.service,
      offers,
      offersCreatedAt: ctx.now.toISOString(),
      pendingSlotId: undefined,
    };
    return {
      result: {
        service: service.name,
        searched: { from, to, time_of_day: args.time_of_day },
        slots: offers.map((o) => ({ slot_id: o.slotId, label: o.label, trainer: o.trainerName })),
      },
    };
  },

  async select_slot(ctx, { slot_id }) {
    const offer = validOffer(ctx.state.offers, ctx.state.offersCreatedAt, ctx.now, slot_id);
    if (!offer) return { result: { error: "Vorschlag nicht (mehr) gültig – bitte neue Termine suchen" } };
    ctx.state = { ...ctx.state, pendingSlotId: slot_id };
    const minutes = Math.round((new Date(offer.endsAt).getTime() - new Date(offer.startsAt).getTime()) / 60_000);
    return {
      result: { slot_id, label: offer.label, trainer: offer.trainerName, service: offer.serviceName, duration_minutes: minutes },
    };
  },

  async book_appointment(ctx, { slot_id }) {
    // Serverseitige Bedingungen: Termin wurde vorgemerkt UND der Kunde hat in dieser Nachricht zugestimmt
    if (ctx.state.pendingSlotId !== slot_id) {
      return { result: { status: "invalid", error: "Termin muss zuerst ausgewählt und bestätigt werden" } };
    }
    if (!isAffirmative(ctx.customerText)) {
      return { result: { status: "invalid", error: "Ausdrückliche Bestätigung des Kunden fehlt – bitte nachfragen" } };
    }
    const offer = validOffer(ctx.state.offers, ctx.state.offersCreatedAt, ctx.now, slot_id);
    if (!offer) return { result: { status: "invalid", error: "Vorschlag abgelaufen – bitte neue Termine suchen" } };

    const { status } = await (await getCrmProvider(ctx.db, ctx.config, ctx.businessId)).scheduling.book({
      businessId: ctx.businessId,
      contactId: ctx.contactId,
      conversationId: ctx.conversationId,
      trainerId: offer.trainerId,
      serviceId: offer.serviceId,
      startsAt: offer.startsAt,
      idempotencyKey: `conv:${ctx.conversationId}:${offer.trainerId}:${offer.startsAt}`,
      createdBy: "assistant",
    });
    if (status === "booked" || status === "already_booked") {
      ctx.state = { bookingService: ctx.state.bookingService };
    } else if (status === "conflict" || status === "too_soon" || status === "outside_hours") {
      ctx.state = { bookingService: ctx.state.bookingService };
    }
    return {
      result: {
        status: status === "too_soon" || status === "outside_hours" ? "conflict" : status,
        label: offer.label,
        trainer: offer.trainerName,
        service: offer.serviceName,
      },
    };
  },
};

function validOffer(offers: SlotOffer[] | undefined, createdAt: string | undefined, now: Date, slotId: string) {
  if (!offers || !createdAt) return undefined;
  if (now.getTime() - new Date(createdAt).getTime() > OFFER_TTL_MS) return undefined;
  return offers.find((o) => o.slotId === slotId);
}
