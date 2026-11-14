import { describe, expect, it } from "vitest";
import { parseDateHint, TIME_OF_DAY_WINDOWS } from "@/domain/date-hints";
import { computeSlots } from "@/domain/slots";
import { berlinHm } from "@/lib/time";

// 2026-10-13 ist ein Dienstag
const TODAY = "2026-10-13";

describe("parseDateHint", () => {
  it("morgen nachmittag", () => {
    expect(parseDateHint("Morgen Nachmittag", TODAY)).toEqual({ dateFrom: "2026-10-14", dateTo: "2026-10-14", timeOfDay: "afternoon", around: undefined });
  });
  it("übermorgen (Umlaut)", () => {
    expect(parseDateHint("übermorgen abends", TODAY)?.dateFrom).toBe("2026-10-15");
  });
  it("Wochentag mit Uhrzeit", () => {
    expect(parseDateHint("Am Freitag um 17 Uhr", TODAY)).toMatchObject({ dateFrom: "2026-10-16", around: "17:00" });
  });
  it("heutiger Wochentag zählt als heute", () => {
    expect(parseDateHint("Dienstag", TODAY)?.dateFrom).toBe("2026-10-13");
  });
  it("übernächste Woche / in zwei Wochen → Montag bis Samstag der Woche danach", () => {
    expect(parseDateHint("Übernächste Woche vormittags", TODAY)).toMatchObject({ dateFrom: "2026-10-26", dateTo: "2026-10-31", timeOfDay: "morning" });
    expect(parseDateHint("in zwei Wochen am Nachmittag", TODAY)).toMatchObject({ dateFrom: "2026-10-26", dateTo: "2026-10-31", timeOfDay: "afternoon" });
  });

  it("nächste Woche → Montag bis Samstag", () => {
    expect(parseDateHint("nächste Woche vormittags", TODAY)).toMatchObject({ dateFrom: "2026-10-19", dateTo: "2026-10-24", timeOfDay: "morning" });
  });
  it("Datum ohne Jahr in der Vergangenheit → nächstes Jahr", () => {
    expect(parseDateHint("am 2.1.", TODAY)?.dateFrom).toBe("2027-01-02");
    expect(parseDateHint("am 20.10. um 10:30", TODAY)).toMatchObject({ dateFrom: "2026-10-20", around: "10:30" });
  });
  it("nur Tageszeit → nächste 7 Tage", () => {
    expect(parseDateHint("lieber abends", TODAY)).toMatchObject({ dateFrom: TODAY, dateTo: "2026-10-19", timeOfDay: "evening" });
  });
  it("„Guten Morgen“ ist kein Datum", () => {
    expect(parseDateHint("Guten Morgen", TODAY)).toBeUndefined();
  });
  it("ohne Hinweis → undefined", () => {
    expect(parseDateHint("Ich möchte ein Probetraining buchen.", TODAY)).toBeUndefined();
  });
});

describe("Wochentag, der heute ist", () => {
  // 13.10.2026 ist ein Dienstag
  const TUESDAY = "2026-10-13";
  it("Uhrzeit liegt noch vor uns → heute", () => {
    expect(parseDateHint("Dienstag um 19 Uhr", TUESDAY, "10:30")?.dateFrom).toBe("2026-10-13");
  });
  it("Uhrzeit ist schon vorbei → nächste Woche", () => {
    expect(parseDateHint("Dienstag um 19 Uhr", TUESDAY, "21:40")?.dateFrom).toBe("2026-10-20");
  });
  it("ohne Uhrzeit: abends ab 20 Uhr → nächste Woche, vorher heute", () => {
    expect(parseDateHint("am Dienstag", TUESDAY, "20:15")?.dateFrom).toBe("2026-10-20");
    expect(parseDateHint("am Dienstag", TUESDAY, "15:00")?.dateFrom).toBe("2026-10-13");
  });
  it("ohne bekannte Uhrzeit bleibt es wie bisher bei heute", () => {
    expect(parseDateHint("Dienstag um 19 Uhr", TUESDAY)?.dateFrom).toBe("2026-10-13");
  });
});

describe("Tageszeiten (Beginn des Termins)", () => {
  it("Vormittag bis 12 Uhr, Mittag 11:30–14 Uhr, Nachmittag ab 13 Uhr", () => {
    expect(TIME_OF_DAY_WINDOWS.morning).toEqual(["06:00", "12:00"]);
    expect(TIME_OF_DAY_WINDOWS.midday).toEqual(["11:30", "14:00"]);
    expect(TIME_OF_DAY_WINDOWS.afternoon).toEqual(["13:00", "17:00"]);
  });

  it("„nachmittags“ bietet nichts vor 13 Uhr an, „vormittags“ nichts ab 12 Uhr", () => {
    const day = "2026-10-14";
    const base = { rules: [{ resourceId: "r", weekday: 3, start: "08:00", end: "18:00" }], busy: [], durationMinutes: 30, dateFrom: day, dateTo: day, now: new Date("2026-10-13T08:00:00Z"), leadMinutes: 0 };
    const starts = (w: keyof typeof TIME_OF_DAY_WINDOWS) => computeSlots({ ...base, window: TIME_OF_DAY_WINDOWS[w] }).map((s) => berlinHm(s.startsAt));
    expect(starts("afternoon")[0]).toBe("13:00");
    expect(starts("afternoon").at(-1)).toBe("16:30");
    expect(starts("morning").at(-1)).toBe("11:30");
    expect(starts("midday")).toEqual(["11:30", "12:00", "12:30", "13:00", "13:30"]);
  });
});
