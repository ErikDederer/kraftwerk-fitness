import { describe, expect, it } from "vitest";
import { createMockModel } from "@/assistant/mock-model";
import { sanitizeAssistantText } from "@/assistant/output-filter";
import { parseToolArgs } from "@/assistant/tools";
import type { ModelContext } from "@/assistant/types";

const ctx = (over: Partial<ModelContext> = {}): ModelContext => ({
  today: "2026-10-13",
  nowLabel: "Dienstag",
  state: {},
  availableTools: ["get_studio_information", "handoff_to_staff", "get_available_slots", "select_slot", "book_appointment", "get_membership_link"],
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
    expect(parseToolArgs("book_appointment", '{"slot_id":"S1","studio_id":"y"}').ok).toBe(false);
  });
  it("lehnt unbekannte Werkzeuge und ungültiges JSON ab", () => {
    expect(parseToolArgs("run_sql", "{}").ok).toBe(false);
    expect(parseToolArgs("select_slot", "{nope").ok).toBe(false);
    expect(parseToolArgs("select_slot", '{"slot_id":"S9"}').ok).toBe(false);
  });
  it("akzeptiert gültige Argumente", () => {
    expect(parseToolArgs("get_studio_information", '{"topic":"pricing"}').ok).toBe(true);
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
