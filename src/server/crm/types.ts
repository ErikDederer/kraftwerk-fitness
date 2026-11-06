import type { SchedulingProvider } from "@/server/scheduling/provider";

/**
 * Abstraktion der Buchungssoftware (CRM). Die Assistenz und die MCP-Werkzeuge sprechen nur
 * mit dieser Schnittstelle. Adapter: „internal“ (eigener Kalender in Supabase) und
 * „magicline“ (Stub mit fiktiven Daten, bis API-Zugang vorliegt – HANDOFF.md H6).
 */
export type CrmContact = {
  id: string;
  name: string;
  lifecycle: "lead" | "member" | "unknown";
  source: string;
  /** Telefonnummer nur maskiert (Datenminimierung gegenüber Werkzeugen/Modellen) */
  phoneMasked: string | null;
};

export type CrmVisit = { at: string; kind: "checkin" | "appointment" };

export type CrmAppointment = { id: string; startsAt: string; endsAt: string; service: string; trainer: string; status: string };

export type CrmContactDetails = CrmContact & {
  membershipStatus: "not_sent" | "sent" | "completed" | "unknown" | "external";
  lastVisitAt: string | null;
  visitsLast90Days: number | null;
  upcomingAppointments: CrmAppointment[];
};

export interface CrmProvider {
  readonly name: "internal" | "magicline";
  /** Daten stammen aus einer Simulation (nur Demo) */
  readonly simulated: boolean;
  findContacts(businessId: string, query: string, limit?: number): Promise<CrmContact[]>;
  getContact(businessId: string, contactId: string): Promise<CrmContactDetails | null>;
  listVisits(businessId: string, contactId: string, limit?: number): Promise<CrmVisit[] | null>;
  scheduling: SchedulingProvider;
}

export class CrmNotConfiguredError extends Error {
  constructor(provider: string) {
    super(`CRM „${provider}“ ist nicht konfiguriert`);
    this.name = "CrmNotConfiguredError";
  }
}

export function maskPhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  return phone.length <= 6 ? "•••" : `${phone.slice(0, 4)}•••${phone.slice(-3)}`;
}
