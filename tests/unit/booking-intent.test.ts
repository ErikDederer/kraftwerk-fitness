import { describe, expect, it } from "vitest";
import { detectBookingIntent } from "@/assistant/mock-model";
import { normalize } from "@/domain/intents";
import { summarizeUsage } from "@/domain/pricing";

const intent = (text: string) => detectBookingIntent(normalize(text));

describe("Absicht zur eigenen Buchung", () => {
  it.each([
    ["Ich muss meinen Termin leider absagen", "cancel"],
    ["Bitte storniere meine Reservierung", "cancel"],
    ["Ich kann morgen leider nicht kommen", "cancel"],
    ["Sag bitte den Tisch für heute ab", "cancel"],
    ["Kann ich meinen Termin verschieben?", "reschedule"],
    ["Ich würde gern umbuchen", "reschedule"],
    ["Geht auch eine andere Uhrzeit?", "reschedule"],
    ["Wann ist mein Termin?", "info"],
  ])("%s → %s", (text, expected) => {
    expect(intent(text)).toBe(expected);
  });

  it.each([
    "Bis wann kann ich absagen?",
    "Was kostet eine Stornierung?",
    "Wie sind eure Regeln zum Verschieben?",
    "Ich möchte einen Termin buchen",
    "Habt ihr morgen geöffnet?",
    "Das klappt leider nicht",
  ])("%s → keine Absicht", (text) => {
    expect(intent(text)).toBeUndefined();
  });
});

describe("Kosten: Hinweis-Vorlagen", () => {
  it("zählen zu den Service-Nachrichten, nicht zur Werbung", () => {
    const { spentEur, breakdown } = summarizeUsage([
      { kind: "whatsapp_utility", units: 1, cost_eur: 0.05 },
      { kind: "whatsapp_template", units: 1, cost_eur: 0.11 },
    ]);
    expect(spentEur).toBe(0.16);
    expect(breakdown).toMatchObject({ serviceEur: 0.05, serviceMessages: 1, marketingEur: 0.11, marketingMessages: 1 });
  });
});
