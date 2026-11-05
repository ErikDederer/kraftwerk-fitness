import { describe, expect, it } from "vitest";
import { aiResolutionRate, countChannelStarts, maskName, medianResponseSeconds, monthProjection, savings, whatsappSavings } from "@/domain/kpis";

describe("Kennzahlen", () => {
  it("Anteil von der KI gelöst", () => {
    expect(aiResolutionRate(0, 0)).toBeNull();
    expect(aiResolutionRate(10, 3)).toBe(70);
    expect(aiResolutionRate(2, 5)).toBe(0);
  });

  it("Median-Antwortzeit je Kundennachricht; Team-Antworten beenden die Wartezeit", () => {
    const t = (s: number) => new Date(Date.UTC(2026, 0, 1, 10, 0, s)).toISOString();
    const msgs = [
      { role: "customer", createdAt: t(0), conversationId: "a" },
      { role: "assistant", createdAt: t(4), conversationId: "a" },
      { role: "customer", createdAt: t(10), conversationId: "a" },
      { role: "assistant", createdAt: t(16), conversationId: "a" },
      { role: "customer", createdAt: t(0), conversationId: "b" },
      { role: "staff", createdAt: t(30), conversationId: "b" },
      { role: "assistant", createdAt: t(40), conversationId: "b" },
      { role: "customer", createdAt: t(50), conversationId: "c" },
      { role: "assistant", createdAt: t(58), conversationId: "c" },
    ];
    expect(medianResponseSeconds(msgs)).toBe(6);
    expect(medianResponseSeconds([])).toBeNull();
  });

  it("Ersparnis", () => {
    expect(savings(120, 3, 18)).toEqual({ hours: 6, eur: 108 });
    expect(savings(0, 3, 18)).toEqual({ hours: 0, eur: 0 });
  });

  it("Präsentationsmodus maskiert Namen", () => {
    expect(maskName("Lea Schneider", 0)).toBe("Kontakt A");
    expect(maskName("x", 2)).toBe("Kontakt C");
  });
});

describe("WhatsApp-Ersparnis", () => {
  const prices = { marketingEur: 0.1131, utilityEur: 0.0456, serviceEur: 0.0456, freeServicePerMonth: 1000 };
  it("Service-Gespräche im Freikontingent kosten nichts und sparen den Marketing-Preis", () => {
    const r = whatsappSavings({ whatsappCustomerStarted: 40, whatsappMarketing: 10, freeChannels: 7 }, prices);
    expect(r).toMatchObject({ serviceCostEur: 0, avoidedMarketingEur: 4.52, savedEur: 4.52, marketingCostEur: 1.13, freeServiceLeft: 960 });
  });
  it("über dem Freikontingent wird der Service-Preis abgezogen", () => {
    const r = whatsappSavings({ whatsappCustomerStarted: 1100, whatsappMarketing: 0, freeChannels: 0 }, prices);
    expect(r.serviceCostEur).toBe(4.56);
    expect(r.avoidedMarketingEur).toBe(124.41);
    expect(r.savedEur).toBe(119.85);
    expect(r.freeServiceLeft).toBe(0);
  });
  it("Preise kommen aus der Konfiguration", () => {
    const r = whatsappSavings({ whatsappCustomerStarted: 10, whatsappMarketing: 0, freeChannels: 0 }, { ...prices, marketingEur: 0.2, freeServicePerMonth: 0, serviceEur: 0.05 });
    expect(r.savedEur).toBe(1.5);
  });
  it("ordnet Gespräche nach Kanal und erster Nachricht", () => {
    const convs = [
      { id: "a", channel: "whatsapp" },
      { id: "b", channel: "whatsapp" },
      { id: "c", channel: "instagram" },
      { id: "d", channel: "web" },
      { id: "e", channel: "whatsapp" },
    ];
    const first = new Map([["a", "customer"], ["b", "assistant"], ["c", "customer"], ["d", "customer"]]);
    expect(countChannelStarts(convs, first)).toEqual({ whatsappCustomerStarted: 1, whatsappMarketing: 1, freeChannels: 2 });
  });
});

describe("Monatshochrechnung", () => {
  it("rechnet den bisherigen Wert auf den ganzen Monat hoch", () => {
    expect(monthProjection(10, "2026-11-01", "2026-11-05")).toEqual({ projectedEur: 60, elapsedDays: 5, daysInMonth: 30, rough: true });
    expect(monthProjection(31, "2026-12-01", "2026-12-31")).toMatchObject({ projectedEur: 31, elapsedDays: 31, rough: false });
    // Erster Tag zählt als ein Tag; Februar hat 28 Tage
    expect(monthProjection(2, "2027-02-01", "2027-02-01")).toMatchObject({ projectedEur: 56, elapsedDays: 1, daysInMonth: 28 });
  });
});
