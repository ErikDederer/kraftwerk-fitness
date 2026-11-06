import { describe, expect, it } from "vitest";
import { COMMON_QUESTIONS, fillTemplate, matchesSearch, questionnaireFor, sortByQuestionnaire } from "@/domain/branches";

describe("Fragebogen aus dem Branchenpaket", () => {
  it("Grundfragen haben verständliche Frage und Beispiel", () => {
    for (const q of COMMON_QUESTIONS) {
      expect(q.question.endsWith("?")).toBe(true);
      expect(q.example.length).toBeGreaterThan(5);
    }
  });

  it("Paketfragen kommen zuerst, fehlende Grundfragen werden ergänzt, keine doppelt", () => {
    const qs = questionnaireFor({
      questionnaire: [
        { key: "check_in_out", title: "Check-in & Check-out", question: "Wann ist Check-in?", example: "ab 15 Uhr" },
        { key: "pricing", title: "Preise", question: "Was kostet eine Nacht?", example: "ab 79 €" },
      ],
    });
    expect(qs.slice(0, 2).map((q) => q.key)).toEqual(["check_in_out", "pricing"]);
    expect(qs.filter((q) => q.key === "pricing")).toHaveLength(1);
    expect(qs.map((q) => q.key)).toContain("opening_hours");
  });

  it("sortiert Wissensthemen in Fragebogen-Reihenfolge, Unbekanntes ans Ende", () => {
    const qs = questionnaireFor(null);
    const sorted = sortByQuestionnaire([{ key: "x" }, { key: "address" }, { key: "opening_hours" }, { key: "pricing" }], qs);
    expect(sorted.map((s) => s.key)).toEqual(["opening_hours", "address", "pricing", "x"]);
  });

  it("füllt Vorlagen, unbekannte Platzhalter bleiben stehen", () => {
    expect(fillTemplate("Hallo {{1}}, willkommen bei {business}! {x}", { business: "Salon Mia" })).toBe("Hallo {{1}}, willkommen bei Salon Mia! {x}");
  });

  it("Kachelsuche findet über Name, Stichwort und Wörterbuch – umlauttolerant", () => {
    const hotel = { name: "Hotel", group_name: "Übernachten", keywords: ["übernachtung"], vocabulary: { business: "Hotel", resource: "Zimmer" } as never };
    expect(matchesSearch(hotel, "zimmer")).toBe(true);
    expect(matchesSearch(hotel, "Uebernachtung")).toBe(true);
    expect(matchesSearch(hotel, "friseur")).toBe(false);
    expect(matchesSearch(hotel, "")).toBe(true);
  });
});
