import { describe, expect, it } from "vitest";
import { detectPartySize, detectService } from "@/assistant/mock-model";
import { computeSlots } from "@/domain/slots";

const day = "2026-11-10" as never; // Dienstag
const now = new Date("2026-11-09T08:00:00Z");
const rules = (id: string) => [{ resourceId: id, weekday: 2, start: "18:00", end: "22:00" }];

describe("Personenzahl", () => {
  it.each([
    ["Habt ihr Freitag um 19 Uhr einen Tisch für 4?", 4],
    ["Tisch für vier Personen bitte", 4],
    ["wir sind 6 Leute", 6],
    ["zu zweit am Samstag", 2],
    ["für 3 Gäste", 3],
  ])("%s → %i", (text, n) => expect(detectPartySize(text)).toBe(n));

  it("Uhrzeit ist keine Personenzahl", () => {
    expect(detectPartySize("Geht es auch für 4 Uhr?")).toBeUndefined();
    expect(detectPartySize("Haarschnitt morgen um 10")).toBeUndefined();
  });
});

describe("Leistung aus dem Paket", () => {
  const services = [
    { code: "herrenschnitt", name: "Herrenhaarschnitt" },
    { code: "bart", name: "Bart" },
    { code: "reifenwechsel", name: "Reifenwechsel" },
  ];
  it("erkennt Leistungen über ihren Namen", () => {
    expect(detectService("ich brauche einen reifenwechsel", services)).toBe("reifenwechsel");
    expect(detectService("einmal herrenhaarschnitt bitte", services)).toBe("herrenschnitt");
  });
  it("Fitness-Synonyme nur, wenn der Betrieb die Leistung hat", () => {
    expect(detectService("probetraining", services)).toBeUndefined();
    expect(detectService("probetraining", [{ code: "probetraining", name: "Probetraining" }])).toBe("probetraining");
  });
});

describe("Slots mit Kapazität", () => {
  it("Tisch: exklusiv, nur Tische mit genug Plätzen, kleinster passender zuerst", () => {
    const slots = computeSlots({
      rules: [...rules("t2"), ...rules("t4"), ...rules("t6")],
      busy: [],
      durationMinutes: 120,
      dateFrom: day,
      dateTo: day,
      now,
      leadMinutes: 0,
      capacities: new Map([
        ["t2", { capacity: 2, shared: false }],
        ["t4", { capacity: 4, shared: false }],
        ["t6", { capacity: 6, shared: false }],
      ]),
      partySize: 4,
    });
    expect(new Set(slots.map((s) => s.resourceId))).toEqual(new Set(["t4", "t6"]));
    expect(slots[0].resourceId).toBe("t4");
  });

  it("Kurs: geteilte Plätze – voll erst, wenn die Summe die Kapazität überschreitet", () => {
    const start = new Date("2026-11-10T17:00:00Z"); // 18:00 Berlin
    const busy = [{ resourceId: "k", startsAt: start, endsAt: new Date(start.getTime() + 75 * 60_000), partySize: 10 }];
    const base = { rules: rules("k"), busy, durationMinutes: 75, dateFrom: day, dateTo: day, now, leadMinutes: 0, capacities: new Map([["k", { capacity: 12, shared: true }]]) };
    const at18 = (n: number) => computeSlots({ ...base, partySize: n }).some((s) => s.startsAt.getTime() === start.getTime());
    expect(at18(2)).toBe(true);
    expect(at18(3)).toBe(false);
  });

  it("ohne Kapazitätsangaben: wie bisher exklusiv mit einem Platz", () => {
    const slots = computeSlots({ rules: rules("x"), busy: [], durationMinutes: 30, dateFrom: day, dateTo: day, now, leadMinutes: 0, partySize: 2 });
    expect(slots).toEqual([]);
  });
});
