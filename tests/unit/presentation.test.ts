import { describe, expect, it } from "vitest";
import { maskName, maskText } from "@/domain/presentation";

describe("Präsentationsmodus", () => {
  it("derselbe Name ergibt überall dieselbe neutrale Bezeichnung; der Name ist nicht ableitbar", () => {
    expect(maskName("Lea Schneider")).toMatch(/^Kontakt [A-Z]{2}$/);
    expect(maskName("Lea Schneider")).toBe(maskName("  lea schneider "));
    expect(maskName("Lea Schneider")).not.toBe(maskName("Tom Muster"));
    expect(maskName("")).toBe("Kontakt");
    expect(maskName(null)).toBe("Kontakt");
  });

  it("blendet Namen, Telefonnummern und E-Mail-Adressen auch in Texten aus", () => {
    const label = maskName("Emma Hartmann");
    const out = maskText("Hallo Emma, hier ist dein Termin. Frau Hartmann erreicht uns unter +49 170 1234567 oder emma@example.test.", ["Emma Hartmann"]);
    expect(out).toBe(`Hallo ${label}, hier ist dein Termin. Frau ${label} erreicht uns unter [Telefon] oder [E-Mail].`);
    expect(out).not.toMatch(/Emma|Hartmann|170|example/);
    // Wortgrenzen: „Emmas“ bleibt ein anderes Wort, Uhrzeiten und kurze Zahlen bleiben
    expect(maskText("Um 17:30 Uhr, 2 Personen, Emmaus-Platz", ["Emma Hartmann"])).toBe("Um 17:30 Uhr, 2 Personen, Emmaus-Platz");
    // kurze Namensteile (unter drei Buchstaben) werden nicht einzeln ersetzt
    expect(maskText("Li kommt um 10", ["Li Wu"])).toBe("Li kommt um 10");
    expect(maskText(null)).toBe("");
  });
});
