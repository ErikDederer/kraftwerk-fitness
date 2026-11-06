import { describe, expect, it } from "vitest";
import { mapHeaders, normalizePhone, parseConsent, parseCsv, parseDate, parseRows } from "@/domain/contact-import";
import { budgetState, chainMonthlyTotalCents, explainEmptyAudience, firstName, hasFeature, modelCallCostEur, periodStartOf, nextQuarterStartLabel, quarterOf, renderTemplate, businessMonthlyPriceCents, summarizeUsage } from "@/domain/pricing";

const pro = { monthly_price_cents: 44900, chain_discount_percent: 20 };

describe("Preise & Budget", () => {
  it("Ketten: jedes weitere Studio −20 %", () => {
    expect(businessMonthlyPriceCents(pro, 1)).toBe(44900);
    expect(businessMonthlyPriceCents(pro, 2)).toBe(35920);
    expect(chainMonthlyTotalCents(pro, 3)).toBe(44900 + 35920 * 2);
    expect(chainMonthlyTotalCents({ monthly_price_cents: 24900, chain_discount_percent: 20 }, 2)).toBe(24900 + 19920);
  });

  it("Quartal und Abrechnungsmonat in Europe/Berlin", () => {
    expect(quarterOf(new Date("2026-03-31T22:30:00Z"))).toBe("2026-Q2"); // 1. April in Berlin
    expect(quarterOf(new Date("2026-12-31T12:00:00Z"))).toBe("2026-Q4");
    expect(periodStartOf(new Date("2026-10-31T23:30:00Z"))).toBe("2026-11-01");
  });

  it("Budget: Warnungen 80/100 %, Marketing stoppt nur bei „stoppen“", () => {
    expect(budgetState(40, 60, "stop_marketing")).toMatchObject({ thresholds: [], marketingAllowed: true });
    expect(budgetState(50, 60, "stop_marketing")).toMatchObject({ thresholds: [80], marketingAllowed: true });
    expect(budgetState(60, 60, "stop_marketing")).toMatchObject({ thresholds: [80, 100], marketingAllowed: false, overageEur: 0 });
    expect(budgetState(75.5, 60, "pay_as_you_go")).toMatchObject({ marketingAllowed: true, overageEur: 15.5 });
    expect(budgetState(1, 0, "stop_marketing").marketingAllowed).toBe(false);
  });

  it("Funktionsumfang, Kosten, Vorlagen", () => {
    expect(hasFeature({ features: ["campaigns"] }, "campaigns")).toBe(true);
    expect(hasFeature(null, "campaigns")).toBe(false);
    expect(modelCallCostEur(2000, 0.0005)).toBe(0.001);
    expect(modelCallCostEur(2000, undefined)).toBe(0);
    expect(renderTemplate("Hallo {{1}}, {{2}}!", ["Lea"])).toBe("Hallo Lea, !");
    expect(firstName("  Lea-Marie Schneider ")).toBe("Lea-Marie");
    expect(firstName("<script>")).toBe("script");
  });
});

describe("Kontakt-Import", () => {
  it("Telefonnummern", () => {
    expect(normalizePhone("0170 1234567")).toBe("+491701234567");
    expect(normalizePhone("+49 (30) 23125-001")).toBe("+493023125001");
    expect(normalizePhone("0049301234567")).toBe("+49301234567");
    expect(normalizePhone(4917012345678)).toBe("+4917012345678");
    expect(normalizePhone("12")).toBeNull();
    expect(normalizePhone("")).toBeNull();
  });

  it("Einwilligung nur bei eindeutigem Ja", () => {
    for (const v of ["ja", "JA", "x", "1", true, "yes"]) expect(parseConsent(v)).toBe(true);
    for (const v of ["", "nein", "vielleicht", null, 0, "n"]) expect(parseConsent(v)).toBe(false);
  });

  it("Datum", () => {
    expect(parseDate("03.02.2025")?.toISOString().slice(0, 10)).toBe("2025-02-03");
    expect(parseDate("2025-02-03")?.toISOString().slice(0, 10)).toBe("2025-02-03");
    expect(parseDate("gestern")).toBeNull();
  });

  it("Spalten erkennen, Fehler melden, Duplikate erkennen", () => {
    expect(mapHeaders(["Name", "Telefon"]).missing).toEqual(["Einwilligung"]);
    const r = parseRows([
      ["Name", "Telefonnummer", "Einwilligung", "Letzter Besuch", "Status"],
      ["Anna Test", "0170 1111111", "ja", "01.08.2026", "Mitglied"],
      ["Ben Test", "kaputt", "ja", "", ""],
      ["", "0170 2222222", "ja", "", ""],
      ["Anna Doppelt", "+49 170 1111111", "nein", "", ""],
      ["Cara Test", "0170 3333333", "", "", "Interessent"],
    ]);
    expect(r.rows.map((x) => [x.name, x.phone, x.marketingConsent, x.lifecycle])).toEqual([
      ["Anna Test", "+491701111111", true, "member"],
      ["Cara Test", "+491703333333", false, "lead"],
    ]);
    expect(r.rows[0].lastVisitAt?.toISOString().slice(0, 10)).toBe("2026-08-01");
    expect(r.issues.map((i) => i.reason)).toEqual(["Telefonnummer ungültig", "Name fehlt", "Telefonnummer doppelt"]);
  });

  it("CSV mit Semikolon, Anführungszeichen und BOM", () => {
    expect(parseCsv('﻿Name;Telefon;Einwilligung\n"Müller; Eva";0170 1;ja\r\nX;"0170 ""2""";nein')).toEqual([
      ["Name", "Telefon", "Einwilligung"],
      ["Müller; Eva", "0170 1", "ja"],
      ["X", '0170 "2"', "nein"],
    ]);
  });
});

describe("summarizeUsage", () => {
  it("Teile ergeben genau den Budgetverbrauch", () => {
    const rows = [
      { kind: "model_call", units: 1800, cost_eur: 0.0036 },
      { kind: "model_call", units: 1200, cost_eur: "0.0024" },
      { kind: "whatsapp_template", units: 1, cost_eur: 0.1131 },
      { kind: "whatsapp_outbound", units: 1, cost_eur: 0 },
      { kind: "whatsapp_inbound", units: 1, cost_eur: null },
    ];
    const { spentEur, breakdown } = summarizeUsage(rows);
    expect(breakdown).toMatchObject({ modelCalls: 2, modelTokens: 3000, marketingMessages: 1, serviceMessages: 1 });
    expect(spentEur).toBe(0.12);
    expect(Math.abs(breakdown.modelEur + breakdown.marketingEur + breakdown.serviceEur - spentEur)).toBeLessThan(0.011);
  });
});

describe("Kunden zurückholen: leere Vorschau erklären", () => {
  it("nennt Quartalssperre mit Datum, fehlende Einwilligung und leeren Zeitraum", () => {
    expect(nextQuarterStartLabel(new Date("2026-11-05T10:00:00Z"))).toBe("1. Januar 2027");
    expect(nextQuarterStartLabel(new Date("2026-02-10T10:00:00Z"))).toBe("1. April 2026");
    const ctx = { kind: "reactivation" as const, inactiveDays: 60, nextQuarter: "1. Januar 2027" };
    expect(explainEmptyAudience({ eligible: 2, blockedThisQuarter: 3, withoutConsent: 1 }, ctx)).toEqual([]);
    expect(explainEmptyAudience({ eligible: 0, blockedThisQuarter: 3, withoutConsent: 0 }, ctx)).toEqual([
      "3 Personen wurden schon in diesem Quartal angeschrieben – nächste Möglichkeit ab 1. Januar 2027.",
    ]);
    expect(explainEmptyAudience({ eligible: 0, blockedThisQuarter: 1, withoutConsent: 1 }, ctx)).toHaveLength(2);
    expect(explainEmptyAudience({ eligible: 0, blockedThisQuarter: 0, withoutConsent: 0 }, ctx)[0]).toMatch(/länger als 60 Tage/);
    expect(explainEmptyAudience({ eligible: 0, blockedThisQuarter: 0, withoutConsent: 0 }, { ...ctx, kind: "import" })[0]).toMatch(/importierten Liste/);
  });
});
