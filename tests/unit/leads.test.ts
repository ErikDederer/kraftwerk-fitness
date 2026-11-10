import { describe, expect, it } from "vitest";
import { detectTopics } from "@/assistant/mock-model";
import { normalize } from "@/domain/intents";
import { cleanLeadFields, leadQuestion, leadSummary, looksLikeContact, missingLeadFields, usableContactName, type LeadField } from "@/domain/leads";
import { parseToolArgs } from "@/tools/schemas";

const SPEC: LeadField[] = [
  { key: "name", label: "Name", required: true },
  { key: "contact", label: "Telefon oder E-Mail", required: true },
  { key: "topic", label: "Worum geht es?", required: true },
  { key: "location", label: "Ort / PLZ", required: false },
];

describe("Angaben einer Anfrage", () => {
  it("nur Felder des Pakets, getrimmt und gekürzt; Leeres und Fremdes fällt weg", () => {
    const cleaned = cleanLeadFields({ name: "  Paula   Beispiel ", topic: "x".repeat(900), location: " ", admin: "ja", contact: 42 }, SPEC);
    expect(cleaned).toEqual({ name: "Paula Beispiel", topic: "x".repeat(500) });
  });

  it("fehlende Pflichtfelder in der Reihenfolge des Pakets", () => {
    expect(missingLeadFields({ topic: "Heizung" }, SPEC).map((f) => f.key)).toEqual(["name", "contact"]);
    expect(missingLeadFields({ name: "P", contact: "p@example.test", topic: "Heizung" }, SPEC)).toEqual([]);
  });

  it.each([
    ["paula@example.test", true],
    ["Mail: paula@example.test, danke", true],
    ["0151 0000 0042", true],
    ["+49 30 231251", true],
    ["am besten nachmittags", false],
    ["ab 17 Uhr", false],
  ])("Erreichbarkeit: %s → %s", (text, ok) => expect(looksLikeContact(text)).toBe(ok));

  it.each([
    ["Jonas Muster", "Jonas Muster"],
    ["Besucher 4711", undefined],
    ["Clara Brandt (Test 12)", undefined],
    ["+4915100000042", undefined],
    ["Gelöschter Kontakt", undefined],
    ["", undefined],
  ])("Name aus dem Kanal: %s", (display, expected) => expect(usableContactName(display)).toBe(expected));

  it("Rückfragen: bekannte Felder natürlich formuliert (du/Sie), sonst das Label", () => {
    expect(leadQuestion(SPEC[0])).toBe("Wie heißt du?");
    expect(leadQuestion(SPEC[0], true)).toBe("Wie ist Ihr Name?");
    expect(leadQuestion({ key: "size", label: "Fläche (m²)", required: false })).toBe("Fläche (m²)?");
    expect(leadQuestion({ key: "photos", label: "Fotos vorhanden?", required: false })).toBe("Fotos vorhanden?");
  });

  it("Zusammenfassung in Paket-Reihenfolge, Label ohne Fragezeichen", () => {
    expect(leadSummary({ topic: "Heizung", name: "Paula" }, SPEC)).toEqual([
      { key: "name", label: "Name", value: "Paula" },
      { key: "topic", label: "Worum geht es", value: "Heizung" },
    ]);
  });
});

describe("Werkzeug create_inquiry", () => {
  it("strikt: nur Feldschlüssel und Texte, nichts sonst", () => {
    expect(parseToolArgs("create_inquiry", JSON.stringify({ fields: { name: "Paula", topic: "Heizung" } })).ok).toBe(true);
    expect(parseToolArgs("create_inquiry", JSON.stringify({ fields: { name: "Paula" }, business_id: "x" })).ok).toBe(false);
    expect(parseToolArgs("create_inquiry", JSON.stringify({ fields: { "Name!": "Paula" } })).ok).toBe(false);
    expect(parseToolArgs("create_inquiry", JSON.stringify({ fields: { topic: "x".repeat(501) } })).ok).toBe(false);
    expect(parseToolArgs("get_booking_link", "").ok).toBe(true);
    expect(parseToolArgs("get_booking_link", JSON.stringify({ url: "https://boese.example.test" })).ok).toBe(false);
  });
});

describe("Wissensthemen aus dem Paket", () => {
  const topics = [
    { key: "emergency", title: "Notdienst" },
    { key: "area", title: "Einzugsgebiet" },
    { key: "walk_in", title: "Ohne Termin" },
    { key: "handoff_rules", title: "Übergabe an das Team" },
  ];
  it("erkennt Themen über Muster und über Wörter ihres Titels", () => {
    expect(detectTopics(normalize("Habt ihr einen Notdienst?"), topics)).toEqual(["emergency"]);
    expect(detectTopics(normalize("Kommt ihr auch nach Musterdorf?"), topics)).toEqual(["area"]);
  });
  it("Buchungswörter im Titel („Ohne Termin“) machen aus einem Buchungswunsch keine Wissensfrage", () => {
    expect(detectTopics(normalize("Ich möchte morgen einen Termin buchen."), topics)).toEqual([]);
  });
});
