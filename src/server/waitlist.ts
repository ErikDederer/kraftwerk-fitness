import { scoped, type BusinessScope } from "@/server/business-scope";
import { formatWhenIn, isLanguage, type Language } from "@/domain/language";
import "server-only";
import type { AssistantState, SlotOffer } from "@/assistant/types";
import { TIME_OF_DAY_WINDOWS } from "@/domain/date-hints";
import { computeSlots } from "@/domain/slots";
import { customerTexts, voiceFromBusiness } from "@/domain/voice";
import { WAITLIST_HOLD_MS, WAITLIST_QUIET, type TimeOfDay } from "@/domain/waitlist";
import { addDaysYmd, berlinHm, berlinToUtc, berlinYmd, formatSlotLong } from "@/lib/time";
import type { AppConfig } from "@/server/config";
import { getCrmProvider } from "@/server/crm";
import { approvedUtilityTemplate, renderTemplate } from "@/server/reminders";
import type { Db } from "@/server/supabase/clients";

/** Hinweis-Vorlage für Angebote außerhalb des 24-Stunden-Fensters: {{1}} = Vorname, {{2}} = Leistung und Zeitpunkt. */
export const WAITLIST_TEMPLATE_NAME = "warteliste_frei";

/**
 * Bietet frei gewordene Plätze an: je Lauf und Eintrag höchstens ein Angebot, in der Reihenfolge der Einträge.
 * Ein angebotener Platz gilt sofort als belegt (Reservierung) – die nächste Person bekommt ihn nur, wenn das Angebot verfällt.
 * Ob gesendet werden darf (Abmeldung, Nachrichtenfenster), entscheidet die Datenbankfunktion.
 */
export async function processWaitlist(
  db: Db,
  config: AppConfig,
  now: Date,
  opts: { quietHours?: { from: string; to: string } | null; scope?: BusinessScope | null } = {},
): Promise<Record<string, number>> {
  const total = { expired: 0, offered: 0, template: 0, not_sent: 0, waiting: 0 };
  const { data: expired, error: expireError } = await db.rpc("expire_waitlist", { p_now: now.toISOString() });
  if (expireError) throw new Error("Warteliste konnte nicht aufgeräumt werden");
  total.expired = expired ?? 0;

  const quiet = opts.quietHours === undefined ? WAITLIST_QUIET : opts.quietHours;
  const hm = berlinHm(now);
  if (quiet && (hm < quiet.from || hm >= quiet.to)) return { ...total, quiet_hours: 1 };

  const { data: entries, error } = await scoped(
    db
      .from("waitlist_entries")
      .select("id, business_id, date_from, date_to, time_of_day, party_size, services(id, code, name, duration_minutes), contacts(display_name), businesses(name, assistant_name, address_form), conversations(language)")
      .eq("status", "waiting")
      .eq("is_test", false),
    opts.scope,
  )
    .order("created_at")
    .limit(300);
  if (error) throw new Error("Warteliste konnte nicht gelesen werden");

  const today = berlinYmd(now);
  for (const e of entries ?? []) {
    const service = e.services;
    if (!service) continue;
    const scheduling = (await getCrmProvider(db, config, e.business_id)).scheduling;
    const [resources, leadMinutes] = await Promise.all([scheduling.getResources(e.business_id), scheduling.getBookingLeadMinutes(e.business_id)]);
    if (!resources.length) continue;
    const from = e.date_from < today ? today : e.date_from;
    if (e.date_to < from) continue;
    const resourceIds = resources.map((r) => r.id);
    const { rules, busy } = await scheduling.getAvailability(e.business_id, resourceIds, berlinToUtc(from, "00:00"), berlinToUtc(addDaysYmd(e.date_to, 1), "00:00"), now);
    const timeOfDay = e.time_of_day as TimeOfDay;
    const slot = computeSlots({
      rules,
      busy,
      durationMinutes: service.duration_minutes,
      dateFrom: from,
      dateTo: e.date_to,
      now,
      leadMinutes,
      resourceIds,
      capacities: new Map(resources.map((r) => [r.id, { capacity: r.capacity, shared: r.shared }])),
      partySize: e.party_size,
      window: timeOfDay === "any" ? undefined : TIME_OF_DAY_WINDOWS[timeOfDay],
    })[0];
    if (!slot) {
      total.waiting++;
      continue;
    }

    const resourceName = resources.find((r) => r.id === slot.resourceId)?.name ?? "";
    const offer: SlotOffer = {
      slotId: "S1",
      resourceId: slot.resourceId,
      serviceId: service.id,
      startsAt: slot.startsAt.toISOString(),
      endsAt: slot.endsAt.toISOString(),
      label: formatSlotLong(slot.startsAt),
      resourceName,
      serviceName: service.name,
      partySize: e.party_size,
    };
    // Das Gespräch wartet direkt auf das „Ja“ – gebucht wird wie immer erst nach ausdrücklicher Zustimmung
    const state: AssistantState = {
      awaiting: "booking_confirmation",
      bookingService: service.code,
      bookingParty: e.party_size,
      offers: [offer],
      offersCreatedAt: now.toISOString(),
      pendingSlotId: "S1",
    };
    const holdUntil = new Date(Math.min(now.getTime() + WAITLIST_HOLD_MS, slot.startsAt.getTime()));
    const lang: Language = isLanguage(e.conversations?.language) ? e.conversations.language : "de";
    const what = `${service.name}, ${lang === "de" ? offer.label : formatWhenIn(slot.startsAt, lang)}${resourceName ? ` (${resourceName})` : ""}`;
    const params = [(e.contacts?.display_name ?? "").trim().split(/\s+/)[0] || "Hallo", what];
    const template = await approvedUtilityTemplate(db, e.business_id, WAITLIST_TEMPLATE_NAME);
    const { data: outcome, error: rpcError } = await db.rpc("offer_waitlist_slot", {
      p_business_id: e.business_id,
      p_entry_id: e.id,
      p_now: now.toISOString(),
      p_resource_id: slot.resourceId,
      p_starts_at: offer.startsAt,
      p_ends_at: offer.endsAt,
      p_hold_until: holdUntil.toISOString(),
      p_state: state as never,
      p_body: customerTexts(voiceFromBusiness(e.businesses), lang).waitlistOffer(what, WAITLIST_HOLD_MS / 3_600_000),
      ...(template
        ? {
            p_template_body: renderTemplate(template.body, params),
            p_template_meta: { name: template.name, language: template.language, category: template.category, params },
            p_template_cost_eur: config.costs.whatsapp?.utilityEur ?? 0,
          }
        : {}),
    });
    if (rpcError) throw new Error("Angebot von der Warteliste konnte nicht verarbeitet werden");
    if (outcome === "sent") total.offered++;
    else if (outcome === "sent_template") total.template++;
    else if (outcome === "held" || outcome === "not_waiting") total.waiting++;
    else total.not_sent++;
  }
  return total;
}
