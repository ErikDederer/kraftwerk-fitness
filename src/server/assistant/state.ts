import { z } from "zod";
import { AWAITING, SERVICE_CODES, type AssistantState } from "@/assistant/types";

const offerSchema = z.object({
  slotId: z.string().regex(/^S[1-3]$/),
  trainerId: z.uuid(),
  serviceId: z.uuid(),
  startsAt: z.string(),
  endsAt: z.string(),
  label: z.string().max(120),
  trainerName: z.string().max(80),
  serviceName: z.string().max(80),
});

const stateSchema = z.object({
  awaiting: z.enum(AWAITING).optional(),
  bookingService: z.enum(SERVICE_CODES).optional(),
  offers: z.array(offerSchema).max(3).optional(),
  offersCreatedAt: z.string().optional(),
  pendingSlotId: z.string().regex(/^S[1-3]$/).optional(),
});

/** Liest den gespeicherten Zustand defensiv; Ungültiges wird verworfen. */
export function parseAssistantState(raw: unknown): AssistantState {
  const parsed = stateSchema.safeParse(raw ?? {});
  return parsed.success ? parsed.data : {};
}
