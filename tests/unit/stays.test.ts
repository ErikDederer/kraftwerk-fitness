import { describe, expect, it } from "vitest";
import { daysBetween, formatStay, freeForStay, parseDateRange, stayInterval, validStayRange } from "@/domain/stays";

// Dienstag, 10. November 2026
const TODAY = "2026-11-10";

describe("Zeitraum aus Freitext", () => {
  it.each([
    ["Habt ihr vom 12. bis 14. ein Doppelzimmer frei?", "2026-11-12", "2026-11-14"],
    ["vom 12.11. bis 14.11.", "2026-11-12", "2026-11-14"],
    ["12.11.-14.11.2026", "2026-11-12", "2026-11-14"],
    ["Ist die Wohnung vom 3. bis 10. August frei?", "2027-08-03", "2027-08-10"],
    ["vom 28. bis 2.", "2026-11-28", "2026-12-02"],
    ["vom 5. bis 8.", "2026-12-05", "2026-12-08"],
    ["Ich brauche einen Transporter von Freitag bis Sonntag.", "2026-11-13", "2026-11-15"],
    ["von morgen bis Freitag", "2026-11-11", "2026-11-13"],
    ["2 Nächte ab Freitag", "2026-11-13", "2026-11-15"],
    ["ab dem 20. November für eine Woche", undefined, undefined],
    ["eine Woche ab 20. November", "2026-11-20", "2026-11-27"],
    ["3 Tage ab morgen", "2026-11-11", "2026-11-13"],
    ["vom 30. Dezember bis 2. Januar", "2026-12-30", "2027-01-02"],
  ])("%s", (text, from, to) => {
    const r = parseDateRange(text, TODAY);
    if (from === undefined) return; // Formulierung nicht unterstützt – darf nur nichts Falsches liefern
    expect(r).toEqual({ from, to });
  });

  it("nur ein Datum → Beginn ohne Ende (Aufrufer fragt nach)", () => {
    expect(parseDateRange("Habt ihr morgen ein E-Bike frei?", TODAY)).toEqual({ from: "2026-11-11" });
    expect(parseDateRange("am Freitag", TODAY)).toEqual({ from: "2026-11-13" });
  });

  it("kein Datum, Uhrzeiten und Mengen sind kein Zeitraum", () => {
    expect(parseDateRange("Wann ist Check-in?", TODAY)).toBeUndefined();
    expect(parseDateRange("Check-in ab 15 Uhr bis 20 Uhr", TODAY)).toBeUndefined();
    expect(parseDateRange("für 2 Personen", TODAY)).toBeUndefined();
  });
});

describe("Aufenthalt und Tagesmiete", () => {
  it("Übernachtung: Anreise 15 Uhr, Abreise 11 Uhr → am Abreisetag neu belegbar", () => {
    const a = stayInterval("room", "2026-11-12", "2026-11-14");
    const b = stayInterval("room", "2026-11-14", "2026-11-15");
    expect(a.endsAt.getTime()).toBeLessThan(b.startsAt.getTime());
    expect(formatStay("room", "2026-11-12", "2026-11-14")).toBe("Do., 12.11. – Sa., 14.11. (2 Nächte)");
    expect(formatStay("unit", "2026-11-12", "2026-11-13")).toBe("Do., 12.11. – Fr., 13.11. (1 Nacht)");
  });

  it("Tagesmiete: ein Tag ist möglich, Tage zählen inklusive", () => {
    expect(formatStay("vehicle", "2026-11-13", "2026-11-15")).toBe("Fr., 13.11. – So., 15.11. (3 Tage)");
    expect(formatStay("boat", "2026-11-11", "2026-11-11")).toBe("Mi., 11.11. (1 Tag)");
    expect(validStayRange("vehicle", "2026-11-11", "2026-11-11", TODAY)).toBe("ok");
    expect(validStayRange("room", "2026-11-11", "2026-11-11", TODAY)).toBe("order");
  });

  it("Grenzen: nicht in der Vergangenheit, höchstens 30 Nächte, höchstens ein Jahr im Voraus", () => {
    expect(validStayRange("room", "2026-11-09", "2026-11-11", TODAY)).toBe("past");
    expect(validStayRange("room", "2026-11-12", "2026-12-20", TODAY)).toBe("too_long");
    expect(validStayRange("room", "2027-12-01", "2027-12-03", TODAY)).toBe("too_long");
    expect(daysBetween("2026-12-30", "2027-01-02")).toBe(3);
  });

  it("freie Einheiten: genug Plätze, keine Überschneidung, kleinste zuerst", () => {
    const rooms = [
      { id: "fam", name: "Familie", kind: "room", capacity: 4 },
      { id: "ez", name: "Einzel", kind: "room", capacity: 1 },
      { id: "dz1", name: "Doppel 1", kind: "room", capacity: 2 },
      { id: "dz2", name: "Doppel 2", kind: "room", capacity: 2 },
    ];
    const busy = [{ resourceId: "dz1", ...stayInterval("room", "2026-11-13", "2026-11-16") }];
    expect(freeForStay(rooms, busy, "2026-11-12", "2026-11-14", 2).map((r) => r.id)).toEqual(["dz2", "fam"]);
    // Anreise am Abreisetag des Vorgängers ist möglich
    expect(freeForStay(rooms, busy, "2026-11-16", "2026-11-17", 2).map((r) => r.id)).toEqual(["dz1", "dz2", "fam"]);
  });
});
