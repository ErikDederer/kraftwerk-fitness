import { describe, expect, it } from "vitest";
import { buildSystemPrompt } from "@/assistant/prompt";
import { customerTexts, disclosure, voiceFromBusiness } from "@/domain/voice";

describe("Studio-Stimme", () => {
  it("nutzt Studio- und Assistenznamen in der KI-Offenlegung", () => {
    const v = voiceFromBusiness({ name: "Studio Beispiel", assistant_name: "Kai", address_form: "du" });
    expect(disclosure(v)).toBe("Hallo, ich bin Kai, die digitale Assistenz (KI) von Studio Beispiel.");
    expect(customerTexts(v).reminder).toContain("Kai");
    expect(customerTexts(v).reminder).toContain("Studio Beispiel");
  });

  it("Sie-Form in allen festen Texten", () => {
    const t = customerTexts(voiceFromBusiness({ name: "X", assistant_name: "Nova", address_form: "sie" }));
    for (const text of [t.optOutConfirmation, t.healthReply, t.handoff, t.consentQuestion, t.consentConfirmed, t.reminder]) {
      expect(text).toMatch(/\b(Sie|Ihnen|Ihr|Ihre|Ihrem|Ihrer)\b/);
      expect(text).not.toMatch(/\b(du|dir|dich|dein|deine)\b/);
    }
  });

  it("Standardwerte bei fehlenden Angaben", () => {
    const v = voiceFromBusiness(null);
    expect(v.assistantName).toBe("Tresa");
    expect(v.addressForm).toBe("du");
  });

  it("Systemanweisung enthält Name und Anrede, aber keinen festen Studionamen", () => {
    const p = buildSystemPrompt({ businessName: "Studio Z", assistantName: "Kai", addressForm: "sie" });
    expect(p).toContain("Kai");
    expect(p).toContain("Studio Z");
    expect(p).toContain("siezt");
    expect(p).not.toMatch(/Kraftwerk|Mia/);
  });
});
