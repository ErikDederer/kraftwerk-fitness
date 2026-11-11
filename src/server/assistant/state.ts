import { z } from "zod";
import { AWAITING, SERVICE_CODE_RE, type AssistantState } from "@/assistant/types";

const offerSchema = z.object({
  slotId: z.string().regex(/^S[1-3]$/),
  resourceId: z.uuid(),
  serviceId: z.uuid(),
  startsAt: z.string(),
  endsAt: z.string(),
  label: z.string().max(120),
  resourceName: z.string().max(80),
  serviceName: z.string().max(80),
  partySize: z.number().int().min(1).max(500).optional(),
  stay: z.object({ from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).optional(),
});

const stateSchema = z.object({
  awaiting: z.enum(AWAITING).optional(),
  bookingService: z.string().regex(SERVICE_CODE_RE).optional(),
  bookingParty: z.number().int().min(1).max(500).optional(),
  offers: z.array(offerSchema).max(3).optional(),
  offersCreatedAt: z.string().optional(),
  pendingSlotId: z.string().regex(/^S[1-3]$/).optional(),
  lead: z
    .object({
      fields: z.record(z.string().regex(/^[a-z][a-z0-9_]{1,39}$/), z.string().max(500)),
      asking: z.string().regex(/^[a-z][a-z0-9_]{1,39}$/).optional(),
    })
    .optional(),
  myBookings: z
    .array(
      z.object({
        ref: z.string().regex(/^B[1-3]$/),
        bookingId: z.uuid(),
        label: z.string().max(120),
        resourceName: z.string().max(80),
        serviceName: z.string().max(80),
        serviceCode: z.string().regex(SERVICE_CODE_RE).optional(),
        partySize: z.number().int().min(1).max(500).optional(),
        stay: z.boolean().optional(),
      }),
    )
    .max(3)
    .optional(),
  bookingIntent: z.enum(["cancel", "reschedule", "info"]).optional(),
  pendingBookingRef: z.string().regex(/^B[1-3]$/).optional(),
  rescheduleRef: z.string().regex(/^B[1-3]$/).optional(),
  waitlistWish: z
    .object({
      service: z.string().regex(SERVICE_CODE_RE),
      from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      timeOfDay: z.enum(["morning", "midday", "afternoon", "evening", "any"]),
      party: z.number().int().min(1).max(500),
    })
    .optional(),
});

/** Liest den gespeicherten Zustand defensiv; Ungültiges wird verworfen. */
export function parseAssistantState(raw: unknown): AssistantState {
  const parsed = stateSchema.safeParse(raw ?? {});
  return parsed.success ? parsed.data : {};
}
