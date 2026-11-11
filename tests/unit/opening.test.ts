import { describe, expect, it } from "vitest";
import { closedReason, easterSunday, formatHoursInput, handoffWithOpening, holidaysOf, nextOpeningLabel, openingStatus, openingStatusLine, parseHoursInput, type OpeningSetup } from "@/domain/opening";
import { berlinToUtc } from "@/lib/time";

const weekdays = (opens: string, closes: string, days = [1, 2, 3, 4, 5]) => days.map((weekday) => ({ weekday, opens, closes }));
const setup = (over: Partial<OpeningSetup> = {}): OpeningSetup => ({ rules: weekdays("09:00:00", "18:00:00"), closures: [], state: null, closedOnHolidays: true, ...over });
const at = (ymd: string, hm: string) => berlinToUtc(ymd, hm);

describe("Feiertage", () => {
  it("Ostern und bewegliche Feiertage", () => {
    expect(easterSunday(2026)).toBe("2026-04-05");
    expect(easterSunday(2027)).toBe("2027-03-28");
    const h = holidaysOf(2026, "BY");
    expect(h.get("2026-04-03")).toBe("Karfreitag");
    expect(h.get("2026-04-06")).toBe("Ostermontag");
    expect(h.get("2026-05-14")).toBe("Christi Himmelfahrt");
    expect(h.get("2026-05-25")).toBe("Pfingstmontag");
    expect(h.get("2026-06-04")).toBe("Fronleichnam");
  });

  it("je Bundesland: Reformationstag im Norden, Allerheiligen im Süden und Westen, Buß- und Bettag nur in Sachsen", () => {
    expect(holidaysOf(2026, "HH").has("2026-10-31")).toBe(true);
    expect(holidaysOf(2026, "BY").has("2026-10-31")).toBe(false);
    expect(holidaysOf(2026, "NW").has("2026-11-01")).toBe(true);
    expect(holidaysOf(2026, "BE").has("2026-11-01")).toBe(false);
    expect(holidaysOf(2026, "BE").get("2026-03-08")).toBe("Internationaler Frauentag");
    expect(holidaysOf(2026, "SN").get("2026-11-18")).toBe("Buß- und Bettag");
    expect(holidaysOf(2026, "TH").get("2026-09-20")).toBe("Weltkindertag");
    // ohne Bundesland nur die neun bundesweiten
    expect(holidaysOf(2026, null).size).toBe(9);
    expect(holidaysOf(2026, "BY").size).toBe(12);
  });
});

describe("Stand der Öffnung", () => {
  it("ohne hinterlegte Zeiten: keine Behauptung", () => {
    expect(openingStatus(at("2026-11-11", "12:00"), setup({ rules: [] }))).toEqual({ known: false });
    expect(openingStatusLine(at("2026-11-11", "12:00"), setup({ rules: [] }))).toBeUndefined();
  });

  it("geöffnet, abends, Wochenende", () => {
    expect(openingStatus(at("2026-11-11", "12:00"), setup())).toEqual({ known: true, open: true, until: "18:00" });
    expect(openingStatus(at("2026-11-11", "18:00"), setup())).toMatchObject({ open: false, next: { ymd: "2026-11-12", hm: "09:00" } });
    expect(openingStatus(at("2026-11-11", "07:30"), setup())).toMatchObject({ open: false, next: { ymd: "2026-11-11", hm: "09:00" } });
    expect(openingStatus(at("2026-11-13", "19:00"), setup())).toMatchObject({ open: false, next: { ymd: "2026-11-16", hm: "09:00" } });
  });

  it("Mittagspause: zwei Zeiträume am Tag", () => {
    const lunch = setup({ rules: [...weekdays("11:30", "14:30"), ...weekdays("17:30", "22:00")] });
    expect(openingStatus(at("2026-11-11", "15:00"), lunch)).toMatchObject({ open: false, next: { ymd: "2026-11-11", hm: "17:30" } });
    expect(openingStatus(at("2026-11-11", "21:00"), lunch)).toEqual({ known: true, open: true, until: "22:00" });
  });

  it("Feiertag und Betriebsferien: geschlossen mit Grund, nächste Öffnung danach", () => {
    // 25.12.2026 ist ein Freitag
    expect(openingStatus(at("2026-12-25", "10:00"), setup())).toMatchObject({ open: false, reason: "1. Weihnachtstag", next: { ymd: "2026-12-28", hm: "09:00" } });
    const holidays = setup({ closures: [{ from: "2026-12-24", to: "2027-01-03", label: "Betriebsferien" }] });
    expect(closedReason("2026-12-28", holidays)).toBe("Betriebsferien");
    expect(openingStatus(at("2026-12-28", "10:00"), holidays)).toMatchObject({ open: false, reason: "Betriebsferien", next: { ymd: "2027-01-04", hm: "09:00" } });
    // an Feiertagen geöffnet (z. B. Restaurant)
    expect(openingStatus(at("2026-12-25", "10:00"), setup({ closedOnHolidays: false }))).toMatchObject({ open: true });
  });

  it("Texte: heute, morgen, Wochentag, Datum", () => {
    expect(nextOpeningLabel({ ymd: "2026-11-11", hm: "14:00" }, "2026-11-11")).toBe("heute ab 14:00 Uhr");
    expect(nextOpeningLabel({ ymd: "2026-11-12", hm: "09:00" }, "2026-11-11")).toBe("morgen ab 09:00 Uhr");
    expect(nextOpeningLabel({ ymd: "2026-11-16", hm: "09:00" }, "2026-11-13")).toBe("am Montag ab 09:00 Uhr");
    expect(nextOpeningLabel({ ymd: "2027-01-04", hm: "09:00" }, "2026-12-24")).toBe("am Montag, 4. Januar, ab 09:00 Uhr");
  });

  it("Stand-Zeile nennt kommende geschlossene Tage", () => {
    const line = openingStatusLine(at("2026-12-23", "19:00"), setup({ closures: [{ from: "2026-12-28", to: "2026-12-31", label: "Betriebsferien" }] }))!;
    expect(line).toMatch(/^Stand jetzt: geschlossen – wieder geöffnet morgen ab 09:00 Uhr\./);
    expect(line).toMatch(/Geschlossen in den nächsten Wochen: 28\.12\. bis 31\.12\. \(Betriebsferien\), 25\.12\. \(1\. Weihnachtstag\), 1\.1\. \(Neujahr\)/);
    // 26.12.2026 ist ein Samstag – ohnehin geschlossen, also nicht genannt
    expect(line).not.toMatch(/2\. Weihnachtstag/);
  });
});

describe("Übergabetext mit ehrlicher Erwartung", () => {
  const base = "Ich gebe dein Anliegen an unser Team weiter. Jemand meldet sich hier im Chat bei dir – in der Regel während unserer Öffnungszeiten.";
  it("geöffnet / geschlossen / unbekannt", () => {
    expect(handoffWithOpening(base, { known: false }, "2026-11-11", "de")).toBe(base);
    expect(handoffWithOpening(base, { known: true, open: true, until: "18:00" }, "2026-11-11", "de")).toBe(
      "Ich gebe dein Anliegen an unser Team weiter. Jemand meldet sich hier im Chat bei dir. Wir sind gerade da (bis 18:00 Uhr).",
    );
    expect(handoffWithOpening(base, { known: true, open: false, next: { ymd: "2026-11-12", hm: "09:00" } }, "2026-11-11", "de")).toMatch(
      /bei dir\. Gerade ist geschlossen – wir sind morgen ab 09:00 Uhr wieder für dich da\.$/,
    );
    expect(handoffWithOpening(base, { known: true, open: false, next: { ymd: "2026-11-12", hm: "09:00" } }, "2026-11-11", "de", true)).toMatch(/wieder für Sie da/);
  });
  it("andere Sprachen: Datum und Uhrzeit als Zahlen", () => {
    const en = "I'm passing your request on to our team. Someone will get back to you here in the chat – usually during our opening hours.";
    expect(handoffWithOpening(en, { known: true, open: false, next: { ymd: "2026-11-16", hm: "09:00" } }, "2026-11-13", "en")).toBe(
      "I'm passing your request on to our team. Someone will get back to you here in the chat. We're closed right now and will be back on 16.11. at 09:00.",
    );
  });
});

describe("Eingabe der Zeiten", () => {
  it("versteht übliche Schreibweisen", () => {
    expect(parseHoursInput("9-18")).toEqual({ ok: true, ranges: [{ opens: "09:00", closes: "18:00" }] });
    expect(parseHoursInput("09:00 – 18:30 Uhr")).toEqual({ ok: true, ranges: [{ opens: "09:00", closes: "18:30" }] });
    expect(parseHoursInput("17:30-22, 11.30 bis 14.30")).toEqual({ ok: true, ranges: [{ opens: "11:30", closes: "14:30" }, { opens: "17:30", closes: "22:00" }] });
    expect(parseHoursInput("10-24")).toEqual({ ok: true, ranges: [{ opens: "10:00", closes: "23:59" }] });
    expect(parseHoursInput("")).toEqual({ ok: true, ranges: [] });
    expect(parseHoursInput("geschlossen")).toEqual({ ok: true, ranges: [] });
  });
  it("erklärt Fehler in einem Satz", () => {
    expect(parseHoursInput("vormittags")).toMatchObject({ ok: false, error: expect.stringContaining("Schreib zum Beispiel 9-18") });
    expect(parseHoursInput("18-9")).toMatchObject({ ok: false, error: expect.stringContaining("Ende vor dem Beginn") });
    expect(parseHoursInput("9-14, 13-18")).toMatchObject({ ok: false, error: "Die Zeiträume überschneiden sich." });
    expect(parseHoursInput("25-26")).toMatchObject({ ok: false });
  });
  it("zeigt Gespeichertes im Eingabeformat", () => {
    expect(formatHoursInput([{ weekday: 1, opens: "17:30:00", closes: "22:00:00" }, { weekday: 1, opens: "11:30:00", closes: "14:30:00" }], 1)).toBe("11:30-14:30, 17:30-22:00");
    expect(formatHoursInput([], 2)).toBe("");
  });
});
