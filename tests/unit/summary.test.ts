import { describe, expect, it } from "vitest";
import { cleanSummary, extractiveSummary, SUMMARY_MAX_CHARS, summaryPrompt, transcriptFor } from "@/domain/summary";

describe("Zusammenfassung ohne Modell", () => {
  it("eine gekürzte Zeile je Nachricht, Sprecher benannt", () => {
    const s = extractiveSummary("", [
      { role: "customer", body: "Habt ihr am Samstag\n einen Termin frei?" },
      { role: "assistant", body: "x".repeat(300) },
      { role: "staff", body: "Ich rufe zurück." },
      { role: "customer", body: "   " },
    ]);
    const lines = s.split("\n");
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe("- Kund·in: Habt ihr am Samstag einen Termin frei?");
    expect(lines[1].length).toBeLessThanOrEqual(125);
    expect(lines[1].endsWith("…")).toBe(true);
    expect(lines[2]).toBe("- Team: Ich rufe zurück.");
  });

  it("bleibt unter der Grenze: Ältestes fällt weg, Zeilen bleiben ganz", () => {
    const many = Array.from({ length: 80 }, (_, i) => ({ role: "customer", body: `Frage Nummer ${i + 1} mit etwas Text dahinter` }));
    const s = extractiveSummary("- Kund·in: ganz alt", many);
    expect(s.length).toBeLessThanOrEqual(SUMMARY_MAX_CHARS);
    expect(s).toContain("Frage Nummer 80");
    expect(s).not.toContain("ganz alt");
    expect(s.split("\n").every((l) => l.startsWith("- Kund·in: Frage Nummer"))).toBe(true);
  });
});

describe("Zusammenfassung vom Modell", () => {
  it("Links und Leerzeilen raus, Länge begrenzt", () => {
    expect(cleanSummary("- Wunsch: Termin\n\n- Link https://boese.example.test/x  angeklickt\n")).toBe("- Wunsch: Termin\n- Link angeklickt");
    expect(cleanSummary(Array.from({ length: 200 }, (_, i) => `- Punkt ${i}`).join("\n")).length).toBeLessThanOrEqual(SUMMARY_MAX_CHARS);
  });

  it("Eingabe: frühere Zusammenfassung plus neuer Abschnitt, je Nachricht gekürzt", () => {
    const p = summaryPrompt("- alt", [{ role: "customer", body: "y".repeat(1000) }]);
    expect(p.startsWith("Frühere Zusammenfassung:\n- alt\n\nNeuer Abschnitt des Verlaufs:\nKund·in: ")).toBe(true);
    expect(p.length).toBeLessThan(520);
    expect(summaryPrompt("", [{ role: "assistant", body: "Hallo" }])).toBe("Neuer Abschnitt des Verlaufs:\nAssistenz: Hallo");
    expect(transcriptFor([{ role: "staff", body: "a\nb" }])).toBe("Team: a b");
  });
});
