import { describe, expect, it } from "vitest";
import { waitlistPeriodLabel } from "@/domain/waitlist";

describe("Zeitraum der Warteliste", () => {
  it("ein Tag, mehrere Tage, mit Tageszeit", () => {
    expect(waitlistPeriodLabel("2026-11-16", "2026-11-16", "any")).toBe("Mo., 16.11.");
    expect(waitlistPeriodLabel("2026-11-16", "2026-11-18", "afternoon")).toBe("Mo., 16.11. bis Mi., 18.11., nachmittags");
    expect(waitlistPeriodLabel("2026-12-31", "2027-01-02", "evening")).toBe("Do., 31.12. bis Sa., 2.1., abends");
  });
});
