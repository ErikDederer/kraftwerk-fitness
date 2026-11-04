import { describe, expect, it } from "vitest";
import { aiResolutionRate, maskName, medianResponseSeconds, savings } from "@/domain/kpis";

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
