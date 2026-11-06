import { describe, expect, it } from "vitest";
import { createMockModel } from "@/assistant/mock-model";
import { sanitizeAssistantText } from "@/assistant/output-filter";
import { parseToolArgs } from "@/tools/schemas";
import type { ModelContext } from "@/assistant/types";

const ctx = (over: Partial<ModelContext> = {}): ModelContext => ({
  today: "2026-10-13",
  nowLabel: "Dienstag",
  state: {},
  availableTools: ["get_business_information", "handoff_to_staff", "get_available_slots", "select_slot", "book_appointment", "get_membership_link"],
  trainerNames: ["Anna Weber", "Markus Klein"],
  ...over,
});

async function ask(text: string, c = ctx()) {
  const signal = new AbortController().signal;
  return createMockModel().complete({ messages: [{ role: "user", content: text }], tools: [], context: c, signal });
}

describe("sanitizeAssistantText", () => {
  it("entfernt fremde Links und HTML, behält erlaubte", () => {
    const out = sanitizeAssistantText("Siehe https://evil.example/x und <script>x</script> http://localhost:3000/mitgliedschaft/abc", ["http://localhost:3000"]);
    expect(out).toContain("[Link entfernt]");
    expect(out).not.toContain("evil.example");
    expect(out).not.toContain("<script>");
    expect(out).toContain("http://localhost:3000/mitgliedschaft/abc");
  });
  it("begrenzt die Länge", () => {
    expect(sanitizeAssistantText("a".repeat(5000), []).length).toBeLessThanOrEqual(1200);
  });
});

describe("parseToolArgs", () => {
  it("lehnt zusätzliche Felder wie contact_id ab", () => {
    expect(parseToolArgs("get_membership_link", '{"contact_id":"x"}').ok).toBe(false);
    expect(parseToolArgs("book_appointment", '{"slot_id":"S1","business_id":"y"}').ok).toBe(false);
  });
  it("lehnt unbekannte Werkzeuge und ungültiges JSON ab", () => {
    expect(parseToolArgs("run_sql", "{}").ok).toBe(false);
    expect(parseToolArgs("select_slot", "{nope").ok).toBe(false);
    expect(parseToolArgs("select_slot", '{"slot_id":"S9"}').ok).toBe(false);
  });
  it("akzeptiert gültige Argumente", () => {
    expect(parseToolArgs("get_business_information", '{"topic":"pricing"}').ok).toBe(true);
  });
});

describe("Mock-Modell", () => {
  it("fragt bei Buchungswunsch ohne Zeitangabe nach Tag und Uhrzeit", async () => {
    const r = await ask("Hallo, ich möchte ein Probetraining buchen.");
    expect(r).toMatchObject({ type: "text", awaiting: "booking_when", bookingService: "probetraining" });
  });
  it("sucht Termine, wenn Tag und Tageszeit genannt sind", async () => {
    const r = await ask("morgen nachmittag", ctx({ state: { awaiting: "booking_when", bookingService: "probetraining" } }));
    expect(r.type).toBe("tool_calls");
    if (r.type === "tool_calls") {
      expect(r.calls[0].name).toBe("get_available_slots");
      expect(JSON.parse(r.calls[0].arguments)).toMatchObject({ date_from: "2026-10-14", time_of_day: "afternoon" });
    }
  });
  it("bucht nur nach Bestätigung des vorgemerkten Termins", async () => {
    const state = { awaiting: "booking_confirmation" as const, pendingSlotId: "S2" };
    const yes = await ask("Ja", ctx({ state }));
    expect(yes.type === "tool_calls" && yes.calls[0]).toMatchObject({ name: "book_appointment", arguments: '{"slot_id":"S2"}' });
    const no = await ask("Nein", ctx({ state }));
    expect(no.type).toBe("text");
  });
  it("Preisfrage nutzt das Wissen-Werkzeug statt eigener Zahlen", async () => {
    const r = await ask("Was kostet eine Mitgliedschaft?");
    expect(r.type === "tool_calls" && JSON.parse(r.calls[0].arguments)).toEqual({ topic: "pricing" });
  });
  it("übergibt bei Wunsch nach Mitarbeiter", async () => {
    const r = await ask("Ich möchte mit einem Mitarbeiter sprechen.");
    expect(r.type === "tool_calls" && r.calls[0].name).toBe("handoff_to_staff");
  });
});

describe("Mock-Modell – Terminauswahl", () => {
  const offers = [
    { slotId: "S1", trainerId: "t", serviceId: "s", startsAt: "", endsAt: "", label: "Donnerstag, 5. November, 10:00 Uhr", trainerName: "Anna Weber", serviceName: "Probetraining" },
    { slotId: "S2", trainerId: "t", serviceId: "s", startsAt: "", endsAt: "", label: "Donnerstag, 5. November, 17:00 Uhr", trainerName: "Markus Klein", serviceName: "Probetraining" },
    { slotId: "S3", trainerId: "t", serviceId: "s", startsAt: "", endsAt: "", label: "Freitag, 6. November, 9:30 Uhr", trainerName: "Anna Weber", serviceName: "Probetraining" },
  ];
  offers[2].label = "Freitag, 6. November, 09:30 Uhr";
  const choosing = ctx({ state: { awaiting: "slot_choice", bookingService: "probetraining", offers } });
  const picked = (r: Awaited<ReturnType<typeof ask>>) =>
    r.type === "tool_calls" && r.calls[0].name === "select_slot" ? JSON.parse(r.calls[0].arguments).slot_id : undefined;

  it.each([
    ["2", "S2"],
    ["die 2 bitte", "S2"],
    ["nehme 3", "S3"],
    ["2 passt", "S2"],
    ["lieber die zweite", "S2"],
    ["Die erste!", "S1"],
    ["den letzten bitte", "S3"],
    ["Nr. 1", "S1"],
    ["17 Uhr", "S2"],
    ["um 9:30 passt", "S3"],
    ["17", "S2"],
  ])("„%s“ wählt %s", async (text, slot) => {
    expect(picked(await ask(text, choosing))).toBe(slot);
  });

  it("mehrdeutige oder unverständliche Auswahl → Termine erneut anbieten, keine Übergabe", async () => {
    for (const text of ["1 oder 2", "passt", "ok", "hmm weiß nicht"]) {
      const r = await ask(text, choosing);
      expect(r).toMatchObject({ type: "text", awaiting: "slot_choice" });
      if (r.type === "text") expect(r.text).toContain("1, 2 oder 3");
    }
  });

  it("„passt“ nach erneutem Angebot wird nicht als Ja zur Übergabe gewertet", async () => {
    const again = await ask("passt", choosing);
    expect(again.type === "text" && again.awaiting).toBe("slot_choice");
    const r = await ask("ok", ctx({ state: { awaiting: again.type === "text" ? again.awaiting : undefined, offers } }));
    expect(r.type === "tool_calls" && r.calls[0].name).not.toBe("handoff_to_staff");
  });

  it("bei nur einem Vorschlag gilt „passt“ als Auswahl", async () => {
    const r = await ask("passt", ctx({ state: { awaiting: "slot_choice", offers: [offers[1]] } }));
    expect(picked(r)).toBe("S2");
  });

  it("Zustimmung ohne offene Frage führt nicht zur Übergabe", async () => {
    const r = await ask("ok");
    expect(r).toMatchObject({ type: "text" });
    expect(r.type === "text" && r.awaiting).toBeFalsy();
  });

  it("in der Bestätigung wechselt „die 2 passt“ den Termin statt zu buchen", async () => {
    const r = await ask("die 2 passt doch besser", ctx({ state: { awaiting: "booking_confirmation", pendingSlotId: "S1", offers } }));
    expect(picked(r)).toBe("S2");
  });

  it("neuer Tag während der Auswahl startet eine neue Suche", async () => {
    const r = await ask("lieber am Freitag nachmittag", choosing);
    expect(r.type === "tool_calls" && r.calls[0].name).toBe("get_available_slots");
  });
});

describe("Mock-Modell – mehrere Themen", () => {
  it("fragt Öffnungszeiten und Preise in einem Schritt ab", async () => {
    const r = await ask("Wann habt ihr am Wochenende auf und was kostet ein Abo?");
    expect(r.type).toBe("tool_calls");
    if (r.type === "tool_calls") {
      expect(r.calls.map((c) => JSON.parse(c.arguments).topic)).toEqual(["opening_hours", "pricing"]);
    }
  });

  it("beantwortet alle erkannten Themen", async () => {
    const signal = new AbortController().signal;
    const r = await createMockModel().complete({
      messages: [
        { role: "user", content: "Wann habt ihr am Wochenende auf und was kostet ein Abo?" },
        { role: "assistant", content: "", toolCalls: [] },
        { role: "tool", toolCallId: "a", name: "get_business_information", content: JSON.stringify({ topic: "opening_hours", content: "Sa–So 9–18 Uhr" }) },
        { role: "tool", toolCallId: "b", name: "get_business_information", content: JSON.stringify({ topic: "pricing", content: "Basis 29,90 €" }) },
      ],
      tools: [],
      context: ctx(),
      signal,
    });
    expect(r.type).toBe("text");
    if (r.type === "text") {
      expect(r.text).toContain("Sa–So 9–18 Uhr");
      expect(r.text).toContain("Basis 29,90 €");
      expect(r.awaiting).toBe("membership_link_offer");
    }
  });

  it("Frage plus Buchungswunsch: erst antworten, dann nach dem Termin fragen", async () => {
    const r = await ask("Was muss ich mitbringen? Ich will ein Probetraining machen.");
    expect(r.type === "tool_calls" && JSON.parse(r.calls[0].arguments)).toEqual({ topic: "what_to_bring" });
  });
});
