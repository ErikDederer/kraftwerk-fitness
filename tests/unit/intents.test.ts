import { describe, expect, it } from "vitest";
import { isAffirmative, isGreetingOnly, isNegative, isOptOut, mentionsHealth, wantsHuman } from "@/domain/intents";

describe("isOptOut", () => {
  it.each([
    "Bitte keine weiteren Nachrichten.",
    "keine nachrichten mehr bitte",
    "Schreibt mir nicht mehr",
    "STOP",
    "Ich möchte mich abmelden",
    "Bitte keine Erinnerungen",
  ])("erkennt „%s“", (t) => expect(isOptOut(t)).toBe(true));

  it.each([
    "Kann ich meine Mitgliedschaft kündigen?",
    "Ich möchte meinen Termin abmelden",
    "Hallo, ich möchte ein Probetraining buchen.",
    "Habt ihr keine Duschen?",
  ])("ignoriert „%s“", (t) => expect(isOptOut(t)).toBe(false));
});

describe("Zustimmung / Ablehnung", () => {
  it.each(["Ja", "ja gerne!", "Okay", "Passt", "Ja, bitte buchen"])("Zustimmung: %s", (t) => expect(isAffirmative(t)).toBe(true));
  it.each(["Nein", "nein danke", "Lieber nicht", "nö"])("Ablehnung: %s", (t) => {
    expect(isNegative(t)).toBe(true);
    expect(isAffirmative(t)).toBe(false);
  });
  it("lange Sätze sind keine Kurz-Zustimmung", () => {
    expect(isAffirmative("ja aber eigentlich wollte ich etwas ganz anderes fragen und zwar")).toBe(false);
  });
});

describe("mentionsHealth", () => {
  it.each(["Ich habe Rückenschmerzen", "Nach meiner Knie-OP", "Ich bin schwanger", "Ich nehme Medikamente", "Bandscheibenvorfall letztes Jahr"])(
    "erkennt %s",
    (t) => expect(mentionsHealth(t)).toBe(true),
  );
  it("ignoriert harmlose Fragen", () => expect(mentionsHealth("Wann habt ihr geöffnet?")).toBe(false));
});

describe("wantsHuman", () => {
  it.each(["Ich möchte mit einem Mitarbeiter sprechen.", "Kann mich jemand anrufen?", "Ich will meine Mitgliedschaft kündigen", "Verbinde mich mit dem Team"])(
    "erkennt %s",
    (t) => expect(wantsHuman(t)).toBe(true),
  );
  it("ignoriert normale Fragen", () => expect(wantsHuman("Was kostet die Mitgliedschaft?")).toBe(false));
});

it("isGreetingOnly", () => {
  expect(isGreetingOnly("Hallo!")).toBe(true);
  expect(isGreetingOnly("Hallo, was kostet das?")).toBe(false);
});
