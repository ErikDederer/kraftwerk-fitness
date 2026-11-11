import { describe, expect, it } from "vitest";
import { compareCosts } from "@/domain/cost-comparison";

describe("Kostenvergleich", () => {
  it("bisher teurer → Ersparnis mit Prozent", () => {
    expect(compareCosts(520, 449)).toEqual({ differenceEur: 71, cheaper: true, percent: 14 });
  });
  it("bisher günstiger → ehrlich als Mehrkosten", () => {
    expect(compareCosts(200, 249)).toEqual({ differenceEur: -49, cheaper: false, percent: -24 });
  });
  it("gleich teuer und Vergleichswert 0", () => {
    expect(compareCosts(249, 249)).toEqual({ differenceEur: 0, cheaper: false, percent: 0 });
    expect(compareCosts(0, 249).percent).toBeNull();
  });
});
