import { describe, expect, it } from "vitest";
import { computeSlots, pickSuggestions, type AvailabilityRule } from "@/domain/slots";
import { berlinHm, berlinToUtc } from "@/lib/time";

const T1 = "resource-1";
const T2 = "resource-2";
const everyDay = (resourceId: string, start: string, end: string): AvailabilityRule[] =>
  [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ resourceId, weekday, start, end }));

describe("Zeitumrechnung Europe/Berlin", () => {
  it("Sommerzeit (CEST, UTC+2) und Winterzeit (CET, UTC+1)", () => {
    expect(berlinToUtc("2026-10-24", "08:00").toISOString()).toBe("2026-10-24T06:00:00.000Z");
    expect(berlinToUtc("2026-10-25", "08:00").toISOString()).toBe("2026-10-25T07:00:00.000Z");
    expect(berlinToUtc("2026-03-28", "08:00").toISOString()).toBe("2026-03-28T07:00:00.000Z");
    expect(berlinToUtc("2026-03-29", "08:00").toISOString()).toBe("2026-03-29T06:00:00.000Z");
  });
});

describe("computeSlots", () => {
  const now = new Date("2026-10-13T05:00:00Z"); // Di 07:00 Berlin

  it("berücksichtigt Arbeitszeit, Dauer und Vorlauf", () => {
    const slots = computeSlots({
      rules: [{ resourceId: T1, weekday: 2, start: "08:00", end: "10:00" }],
      busy: [],
      durationMinutes: 60,
      dateFrom: "2026-10-13",
      dateTo: "2026-10-13",
      now,
      leadMinutes: 90, // frühestens 08:30
    });
    expect(slots.map((s) => berlinHm(s.startsAt))).toEqual(["08:30", "09:00"]);
    expect(slots.every((s) => s.endsAt.getTime() - s.startsAt.getTime() === 3_600_000)).toBe(true);
  });

  it("schließt belegte Zeiten des gleichen Trainers aus, nicht anderer Trainer", () => {
    const busyStart = berlinToUtc("2026-10-14", "09:00");
    const slots = computeSlots({
      rules: [...everyDay(T1, "08:00", "11:00"), ...everyDay(T2, "08:00", "11:00")],
      busy: [{ resourceId: T1, startsAt: busyStart, endsAt: new Date(busyStart.getTime() + 30 * 60_000) }],
      durationMinutes: 60,
      dateFrom: "2026-10-14",
      dateTo: "2026-10-14",
      now,
      leadMinutes: 0,
    });
    const t1 = slots.filter((s) => s.resourceId === T1).map((s) => berlinHm(s.startsAt));
    const t2 = slots.filter((s) => s.resourceId === T2).map((s) => berlinHm(s.startsAt));
    expect(t1).toEqual(["08:00", "09:30", "10:00"]); // 08:30 überlappt mit 09:00–09:30; [start, ende) grenzt an
    expect(t2).toEqual(["08:00", "08:30", "09:00", "09:30", "10:00"]);
  });

  it("filtert nach Tageszeit und Trainer", () => {
    const slots = computeSlots({
      rules: [...everyDay(T1, "08:00", "20:00"), ...everyDay(T2, "08:00", "20:00")],
      busy: [],
      durationMinutes: 30,
      dateFrom: "2026-10-14",
      dateTo: "2026-10-14",
      now,
      leadMinutes: 0,
      resourceIds: [T2],
      window: ["17:00", "18:00"],
    });
    expect(slots.map((s) => [s.resourceId, berlinHm(s.startsAt)])).toEqual([
      [T2, "17:00"],
      [T2, "17:30"],
    ]);
  });

  it("liefert über den Wechsel auf Winterzeit korrekte UTC-Zeitpunkte", () => {
    const slots = computeSlots({
      rules: everyDay(T1, "08:00", "08:30"),
      busy: [],
      durationMinutes: 30,
      dateFrom: "2026-10-24",
      dateTo: "2026-10-26",
      now: new Date("2026-10-20T00:00:00Z"),
      leadMinutes: 0,
    });
    expect(slots.map((s) => s.startsAt.toISOString())).toEqual([
      "2026-10-24T06:00:00.000Z",
      "2026-10-25T07:00:00.000Z",
      "2026-10-26T07:00:00.000Z",
    ]);
    expect(slots.every((s) => berlinHm(s.startsAt) === "08:00")).toBe(true);
  });

  it("liefert über den Wechsel auf Sommerzeit korrekte Dauer (Termin über 02:00)", () => {
    const slots = computeSlots({
      rules: [{ resourceId: T1, weekday: 7, start: "01:00", end: "04:00" }],
      busy: [],
      durationMinutes: 60,
      dateFrom: "2026-03-29",
      dateTo: "2026-03-29",
      now: new Date("2026-03-01T00:00:00Z"),
      leadMinutes: 0,
      stepMinutes: 60,
    });
    // 01:00 CET → 03:00 CEST ist real nur 1 Stunde; 03:00–04:00 ebenfalls 1 Stunde
    for (const s of slots) expect(s.endsAt.getTime() - s.startsAt.getTime()).toBe(3_600_000);
    expect(slots.every((s) => s.endsAt.getTime() <= berlinToUtc("2026-03-29", "04:00").getTime())).toBe(true);
  });

  it("schlägt keine vergangenen Tage vor", () => {
    const slots = computeSlots({
      rules: everyDay(T1, "08:00", "09:00"),
      busy: [],
      durationMinutes: 30,
      dateFrom: "2026-10-01",
      dateTo: "2026-10-13",
      now,
      leadMinutes: 0,
    });
    expect(slots.every((s) => s.startsAt >= now)).toBe(true);
  });
});

describe("pickSuggestions", () => {
  const slots = computeSlots({
    rules: [...everyDay(T1, "08:00", "20:00"), ...everyDay(T2, "08:00", "20:00")],
    busy: [],
    durationMinutes: 30,
    dateFrom: "2026-10-14",
    dateTo: "2026-10-14",
    now: new Date("2026-10-13T00:00:00Z"),
    leadMinutes: 0,
  });

  it("liefert höchstens drei verteilte Vorschläge ohne doppelte Startzeit", () => {
    const picked = pickSuggestions(slots, 3);
    expect(picked).toHaveLength(3);
    expect(new Set(picked.map((p) => p.startsAt.getTime())).size).toBe(3);
  });

  it("bevorzugt die Wunschzeit", () => {
    const picked = pickSuggestions(slots, 3, "17:00");
    expect(picked.map((p) => berlinHm(p.startsAt))).toContain("17:00");
  });
});
