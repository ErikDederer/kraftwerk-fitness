import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ModelAdapter, ModelMessage } from "@/assistant/types";
import { HEALTH_PLACEHOLDER } from "@/domain/summary";
import { cleanupFixtures, createBusinessFixture, serviceDb, userDb, type BusinessFixture } from "../support/db";
import { send, testConfig } from "../support/engine";

/**
 * Aufgabe 36: Das Modell bekommt nur die letzten N Nachrichten plus die gespeicherte Zusammenfassung –
 * egal wie lang das Gespräch ist. Gesundheitsangaben erreichen das Modell auch später nicht.
 */

const N = 12; // maxHistoryMessages der Testkonfiguration
let a: BusinessFixture;

/** Fake-Modell, das festhält, was es zu sehen bekommt. */
function capturing(opts: { external?: boolean; summary?: string } = {}) {
  const seen: ModelMessage[][] = [];
  const summarized: string[] = [];
  const adapter: ModelAdapter = {
    name: "capturing",
    isExternal: opts.external ?? false,
    async complete({ messages }) {
      seen.push(messages);
      return { type: "text", text: "Alles klar.", usage: { inputTokens: 10, outputTokens: 5 } };
    },
    ...(opts.external
      ? {
          async summarize({ input }: { input: string }) {
            summarized.push(input);
            return { text: opts.summary ?? "- Kundin fragt nach Terminen", usage: { inputTokens: 200, outputTokens: 40 } };
          },
        }
      : {}),
  };
  return { adapter, seen, summarized };
}

async function conversationWith(count: number, body: (i: number) => { role: "customer" | "assistant"; body: string; meta?: Record<string, unknown> }) {
  const db = serviceDb();
  const { data: contact } = await db.from("contacts").insert({ business_id: a.businessId, display_name: "Langes Gespräch", source: "website" }).select("id").single().throwOnError();
  const { data: conv } = await db.from("conversations").insert({ business_id: a.businessId, contact_id: contact!.id }).select("id").single().throwOnError();
  const start = Date.now() - count * 60_000;
  await db
    .from("messages")
    .insert(
      Array.from({ length: count }, (_, i) => {
        const m = body(i);
        return { business_id: a.businessId, conversation_id: conv!.id, role: m.role, body: m.body, meta: (m.meta ?? {}) as never, created_at: new Date(start + i * 60_000).toISOString() };
      }),
    )
    .throwOnError();
  return { conversationId: conv!.id, contactId: contact!.id };
}

const convRow = async (id: string) => (await serviceDb().from("conversations").select("summary, summary_upto, summary_upto_id").eq("id", id).single()).data!;
const dialog = (messages: ModelMessage[]) => messages.filter((m) => m.role === "user" || m.role === "assistant");
const systemText = (messages: ModelMessage[]) => messages.filter((m) => m.role === "system").map((m) => m.content).join("\n");

beforeAll(async () => {
  a = await createBusinessFixture("ctx");
});
afterAll(cleanupFixtures);

describe("Kontextfenster", () => {
  it("langes Gespräch: höchstens N Nachrichten gehen an das Modell; Älteres kommt als Zusammenfassung", async () => {
    const { conversationId } = await conversationWith(40, (i) => ({ role: i % 2 === 0 ? "customer" : "assistant", body: `Nachricht ${i + 1} ${i % 2 === 0 ? "Frage zur Sauna" : "Antwort zur Sauna"}` }));
    const model = capturing();
    const cfg = { adapter: model.adapter, config: testConfig() };

    expect(await send(a.businessId, conversationId, "Und was kostet das?", cfg)).toBe("replied");
    const first = model.seen[0];
    expect(dialog(first)).toHaveLength(N);
    expect(dialog(first).at(-1)).toEqual({ role: "user", content: "Und was kostet das?" });
    // älteste Nachrichten sind nicht im Fenster – und beim ersten Mal gibt es noch keine Zusammenfassung
    expect(JSON.stringify(first)).not.toContain("Nachricht 1 ");
    expect(systemText(first)).not.toContain("Bisheriger Verlauf");

    // Nach der Antwort wurde zusammengefasst: alles vor dem Fenster
    const row = await convRow(conversationId);
    expect(row.summary).toContain("Nachricht 3 Frage zur Sauna");
    // die Nachrichten im Fenster (ab 30) stehen nicht in der Zusammenfassung
    expect(row.summary).not.toContain("Nachricht 31 ");
    expect(row.summary.length).toBeLessThanOrEqual(1200);
    expect(row.summary_upto).not.toBeNull();

    expect(await send(a.businessId, conversationId, "Danke, und am Wochenende?", cfg)).toBe("replied");
    const second = model.seen[1];
    expect(dialog(second)).toHaveLength(N);
    expect(systemText(second)).toContain("Bisheriger Verlauf (Zusammenfassung, ältere Nachrichten):");
    expect(systemText(second)).toContain("Frage zur Sauna");
  });

  it("kurzes Gespräch: keine Zusammenfassung, kein zusätzlicher Aufwand", async () => {
    const { conversationId } = await conversationWith(4, (i) => ({ role: i % 2 === 0 ? "customer" : "assistant", body: `Kurz ${i}` }));
    const model = capturing({ external: true });
    await send(a.businessId, conversationId, "Hallo", { adapter: model.adapter, config: testConfig() });
    expect(model.summarized).toHaveLength(0);
    expect((await convRow(conversationId)).summary).toBe("");
  });

  it("Zusammenfassung wird fortgeschrieben – bereits Zusammengefasstes wird nicht erneut gelesen", async () => {
    const { conversationId } = await conversationWith(30, (i) => ({ role: i % 2 === 0 ? "customer" : "assistant", body: `Runde A ${i + 1}` }));
    const model = capturing({ external: true, summary: "- Kundin interessiert sich für Runde A" });
    const cfg = { adapter: model.adapter, config: testConfig() };
    await send(a.businessId, conversationId, "weiter", cfg);
    expect(model.summarized).toHaveLength(1);
    expect(model.summarized[0]).toContain("Runde A 1");
    const upto = (await convRow(conversationId)).summary_upto;

    // Wenige neue Nachrichten: noch kein neuer Durchlauf
    await send(a.businessId, conversationId, "noch eine Frage", cfg);
    expect(model.summarized).toHaveLength(1);

    // Genug Neues: nur der neue Abschnitt plus die frühere Zusammenfassung
    for (let i = 0; i < 6; i++) await send(a.businessId, conversationId, `Runde B ${i + 1}`, cfg);
    expect(model.summarized.length).toBeGreaterThanOrEqual(2);
    const latest = model.summarized.at(-1)!;
    expect(latest).toContain("Frühere Zusammenfassung:\n- Kundin interessiert sich für Runde A");
    expect(latest).not.toContain("Runde A 1\n");
    expect(new Date((await convRow(conversationId)).summary_upto!).getTime()).toBeGreaterThan(new Date(upto!).getTime());

    // Jeder Zusammenfassungsaufruf ist als Nutzung erfasst (Budget)
    const { data: usage } = await serviceDb().from("usage_events").select("units").eq("business_id", a.businessId).eq("kind", "model_call").eq("units", 240);
    expect(usage!.length).toBe(model.summarized.length);
  });
});

describe("Gesundheitsangaben", () => {
  it("markierte Nachrichten gehen weder im Fenster noch über die Zusammenfassung an das Modell", async () => {
    const secret = "Ich habe seit der Operation Rückenschmerzen";
    const { conversationId } = await conversationWith(30, (i) =>
      i === 3 || i === 27
        ? { role: "customer", body: secret, meta: { possible_health_data: true } }
        : { role: i % 2 === 0 ? "customer" : "assistant", body: `Neutral ${i + 1}` },
    );
    const model = capturing({ external: true });
    const cfg = { adapter: model.adapter, config: testConfig() };
    await send(a.businessId, conversationId, "Habt ihr morgen offen?", cfg);
    await send(a.businessId, conversationId, "Und übermorgen?", cfg);

    const everything = JSON.stringify(model.seen) + model.summarized.join("\n");
    expect(everything).not.toContain("Rückenschmerzen");
    // Im Fenster steht an der Stelle ein Platzhalter
    expect(dialog(model.seen[0]).some((m) => m.content === HEALTH_PLACEHOLDER)).toBe(true);
    expect((await convRow(conversationId)).summary).not.toContain("Operation");
  });
});

describe("Datenschutz", () => {
  it("Löschen eines Kontakts und die Aufbewahrungsfrist entfernen die Zusammenfassung", async () => {
    const db = serviceDb();
    const one = await conversationWith(30, (i) => ({ role: i % 2 === 0 ? "customer" : "assistant", body: `Inhalt ${i + 1}` }));
    const two = await conversationWith(30, (i) => ({ role: i % 2 === 0 ? "customer" : "assistant", body: `Inhalt ${i + 1}` }));
    for (const c of [one, two]) await send(a.businessId, c.conversationId, "ok", { adapter: capturing().adapter, config: testConfig() });
    expect((await convRow(one.conversationId)).summary).not.toBe("");
    expect((await convRow(two.conversationId)).summary).not.toBe("");

    const owner = await userDb(a.ownerEmail);
    expect((await owner.rpc("staff_anonymize_contact", { p_contact_id: one.contactId })).error).toBeNull();
    expect(await convRow(one.conversationId)).toEqual({ summary: "", summary_upto: null, summary_upto_id: null });

    await db.from("conversations").update({ status: "closed" }).eq("id", two.conversationId).throwOnError();
    await db.from("businesses").update({ retention_days_closed_conversations: 30 }).eq("id", a.businessId).throwOnError();
    await db.rpc("apply_retention", { p_business_id: a.businessId, p_now: new Date(Date.now() + 31 * 86_400_000).toISOString() });
    expect((await convRow(two.conversationId)).summary).toBe("");
  });
});
