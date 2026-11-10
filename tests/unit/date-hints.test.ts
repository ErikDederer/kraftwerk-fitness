import { describe, expect, it } from "vitest";
import { parseDateHint } from "@/domain/date-hints";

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
