import { describe, expect, it } from "vitest";
import { BUSINESS_QUESTIONS, questionFor, sortByQuestionnaire } from "@/domain/knowledge";

describe("Fragebogen „Über dein Studio“", () => {
  it("hat für jedes Wissensthema eine Frage mit Beispiel in du-Form", () => {
    for (const q of BUSINESS_QUESTIONS) {
      expect(q.question.endsWith("?")).toBe(true);
      expect(q.example.length).toBeGreaterThan(10);
      expect(q.question).not.toMatch(/\b(Sie|Ihr|Ihre)\b/);
    }
    expect(questionFor("opening_hours")?.question).toBe("Wann hast du geöffnet?");
  });
  it("sortiert nach dem Fragebogen, Unbekanntes ans Ende", () => {
    const sorted = sortByQuestionnaire([{ key: "x" }, { key: "address" }, { key: "opening_hours" }, { key: "pricing" }]);
    expect(sorted.map((s) => s.key)).toEqual(["opening_hours", "pricing", "address", "x"]);
  });
});
