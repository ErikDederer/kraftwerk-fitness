import "server-only";
import { createHash } from "node:crypto";
import { addDaysYmd, berlinToUtc, berlinYmd } from "@/lib/time";
import type { SchedulingProvider } from "@/server/scheduling/provider";
import { CrmNotConfiguredError, maskPhone, type CrmContact, type CrmProvider } from "./types";

/**
 * Magicline-Adapter – STUB. Bis ein API-Zugang vorliegt (HANDOFF.md H6), liefert er im Demo-Modus
 * deterministische, fiktive Daten. Im Connected-Modus wirft er CrmNotConfiguredError, damit niemals
 * erfundene Daten als echt erscheinen.
 */
const FAKE_MEMBERS = ["Alex Sommer", "Bea Winter", "Can Herbst", "Dana Frühling", "Eli Morgen", "Fritzi Abend"];

function seeded(businessId: string, salt: string): number {
  return createHash("sha256").update(`${businessId}:${salt}`).digest().readUInt32BE(0);
}

function fakeContacts(businessId: string): CrmContact[] {
  return FAKE_MEMBERS.map((name, i) => ({
    id: `ml-${i + 1}`,
    name: `${name} (fiktiv)`,
    lifecycle: (i % 3 === 0 ? "lead" : "member") as CrmContact["lifecycle"],
    source: "magicline",
    phoneMasked: maskPhone(`+49302312520${i}`),
  })).filter((_, i) => seeded(businessId, `c${i}`) % 7 !== 0);
}

const stubScheduling: SchedulingProvider = {
  name: "magicline-stub",
  async getService(_businessId, code) {
    // Fiktive Leistung mit dem angefragten Code (Name aus dem Code, z. B. „beratung“ → „Beratung“)
    if (!/^[a-z][a-z0-9_-]{1,39}$/.test(code)) return null;
    const name = code.charAt(0).toUpperCase() + code.slice(1).replace(/[_-]/g, " ");
    return { id: "00000000-0000-4000-8000-0000000000a1", name, durationMinutes: 30, maxParty: 1 };
  },
  async getResources() {
    return [{ id: "00000000-0000-4000-8000-0000000000b1", name: "Magicline-Team (fiktiv)", kind: "staff", capacity: 1, shared: false }];
  },
  async getBookingLeadMinutes() {
    return 120;
  },
  async getAvailability(_businessId, resourceIds) {
    return {
      rules: resourceIds.flatMap((resourceId) => [1, 2, 3, 4, 5, 6].map((weekday) => ({ resourceId, weekday, start: "09:00:00", end: "19:00:00" }))),
      busy: [],
    };
  },
  async book() {
    // Keine echte Buchung im Stub – nur Demo
    return { status: "booked", bookingId: undefined };
  },
};

export type MagiclineConfig = { baseUrl?: string; apiKey?: string; isDemo: boolean };

export function createMagiclineCrm(cfg: MagiclineConfig): CrmProvider {
  const guard = () => {
    if (!cfg.isDemo) throw new CrmNotConfiguredError("magicline");
  };
  return {
    name: "magicline",
    simulated: true,
    scheduling: {
      ...stubScheduling,
      async book(r) {
        guard();
        return stubScheduling.book(r);
      },
    },
    async findContacts(businessId, query, limit = 10) {
      guard();
      const q = query.trim().toLowerCase();
      return fakeContacts(businessId)
        .filter((c) => !q || c.name.toLowerCase().includes(q))
        .slice(0, limit);
    },
    async getContact(businessId, contactId) {
      guard();
      const c = fakeContacts(businessId).find((x) => x.id === contactId);
      if (!c) return null;
      const visits = seeded(businessId, contactId) % 25;
      const daysAgo = seeded(businessId, `${contactId}:last`) % 120;
      return {
        ...c,
        membershipStatus: "external",
        lastVisitAt: berlinToUtc(addDaysYmd(berlinYmd(new Date()), -daysAgo), "18:00").toISOString(),
        visitsLast90Days: visits,
        upcomingBookings: [],
      };
    },
    async listVisits(businessId, contactId, limit = 10) {
      guard();
      const n = Math.min(seeded(businessId, contactId) % 12, limit);
      const today = berlinYmd(new Date());
      return Array.from({ length: n }, (_, i) => ({
        at: berlinToUtc(addDaysYmd(today, -(i * 6 + 2)), "18:30").toISOString(),
        kind: "checkin" as const,
      }));
    },
  };
}
