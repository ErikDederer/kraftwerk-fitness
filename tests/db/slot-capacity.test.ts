import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDaysYmd, berlinToUtc, berlinYmd } from "@/lib/time";
import { cleanupFixtures, createBusinessFixture, serviceDb, type BusinessFixture } from "../support/db";
import { messagesOf, send } from "../support/engine";

/** Aufgabe 33: book_slot mit Kapazität – Tisch (exklusiv, Personenzahl) und Kurs (geteilte Plätze). */

let a: BusinessFixture;
let tableId: string;
let courseId: string;
let reservationId: string;
let classId: string;
const day = addDaysYmd(berlinYmd(new Date()), 2);

beforeAll(async () => {
  a = await createBusinessFixture("cap");
  const db = serviceDb();
  const { data: res } = await db
    .from("resources")
    .insert([
      { business_id: a.businessId, name: "Tisch 4", kind: "table", capacity: 4, shared: false },
      { business_id: a.businessId, name: "Kursraum", kind: "room", capacity: 3, shared: true },
    ])
    .select("id, name")
    .throwOnError();
  tableId = res!.find((r) => r.name === "Tisch 4")!.id;
  courseId = res!.find((r) => r.name === "Kursraum")!.id;
  await db
    .from("availability")
    .insert([tableId, courseId].flatMap((id) => [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ business_id: a.businessId, resource_id: id, weekday, start_time: "08:00", end_time: "23:00" }))))
    .throwOnError();
  const { data: svc } = await db
    .from("services")
    .insert([
      { business_id: a.businessId, code: "tisch", name: "Tischreservierung", duration_minutes: 120, max_party: 8 },
      { business_id: a.businessId, code: "kurs", name: "Kurs", duration_minutes: 60, max_party: 3 },
    ])
    .select("id, code")
    .throwOnError();
  reservationId = svc!.find((s) => s.code === "tisch")!.id;
  classId = svc!.find((s) => s.code === "kurs")!.id;
});

afterAll(cleanupFixtures);

async function contact() {
  const { data } = await serviceDb().from("contacts").insert({ business_id: a.businessId, display_name: `Gast ${randomUUID().slice(0, 6)}`, source: "website" }).select("id").single().throwOnError();
  return data!.id;
}

async function book(resource: string, service: string, time: string, party: number) {
  const { data, error } = await serviceDb().rpc("book_slot", {
    p_business_id: a.businessId,
    p_contact_id: await contact(),
    p_conversation_id: null as unknown as string,
    p_resource_id: resource,
    p_service_id: service,
    p_starts_at: berlinToUtc(day, time).toISOString(),
    p_party_size: party,
    p_idempotency_key: `cap:${randomUUID()}`,
    p_created_by: "staff",
  });
  if (error) throw error;
  return data![0].status;
}

describe("Tisch (exklusiv)", () => {
  it("mehr Personen als Plätze → too_many; passend → gebucht; Überschneidung → conflict", async () => {
    expect(await book(tableId, reservationId, "18:00", 5)).toBe("too_many");
    expect(await book(tableId, reservationId, "18:00", 4)).toBe("booked");
    expect(await book(tableId, reservationId, "19:00", 2)).toBe("conflict");
    expect(await book(tableId, reservationId, "20:00", 2)).toBe("booked");
  });

  it("Personenzahl gespeichert", async () => {
    const { data } = await serviceDb().from("bookings").select("party_size, exclusive").eq("resource_id", tableId).order("starts_at").limit(1).single();
    expect(data).toEqual({ party_size: 4, exclusive: true });
  });
});

describe("Kurs (geteilte Plätze)", () => {
  it("Plätze werden summiert; voll erst bei Überschreitung der Kapazität", async () => {
    expect(await book(courseId, classId, "10:00", 2)).toBe("booked");
    expect(await book(courseId, classId, "10:00", 1)).toBe("booked");
    expect(await book(courseId, classId, "10:00", 1)).toBe("conflict");
    expect(await book(courseId, classId, "11:00", 3)).toBe("booked");
  });

  it("parallel: von 6 gleichzeitigen Einzelbuchungen passen genau 3", async () => {
    const results = await Promise.all(Array.from({ length: 6 }, () => book(courseId, classId, "14:00", 1)));
    expect(results.filter((r) => r === "booked")).toHaveLength(3);
    expect(results.filter((r) => r === "conflict")).toHaveLength(3);
  });
});

describe("Assistentin nutzt die Leistungen des Betriebs", () => {
  it("ohne genannte Leistung gilt die erste des Betriebs (sort) – Tisch für 4 statt Fitness-Standard", async () => {
    const r = await createBusinessFixture("cap-engine");
    const db = serviceDb();
    // Betrieb ohne Fitness-Leistung: nur Tischreservierung (zuerst) und ein Kurs
    await db.from("services").delete().eq("business_id", r.businessId).throwOnError();
    await db.from("resources").delete().eq("business_id", r.businessId).throwOnError();
    await db
      .from("services")
      .insert([
        { business_id: r.businessId, code: "kurs", name: "Kochkurs", duration_minutes: 60, max_party: 3, sort: 1 },
        { business_id: r.businessId, code: "tisch", name: "Tischreservierung", duration_minutes: 120, max_party: 8, sort: 0 },
      ])
      .throwOnError();
    const { data: tables } = await db
      .from("resources")
      .insert([
        { business_id: r.businessId, name: "Tisch 1", kind: "table", capacity: 2, sort: 0 },
        { business_id: r.businessId, name: "Tisch 2", kind: "table", capacity: 4, sort: 1 },
      ])
      .select("id")
      .throwOnError();
    await db
      .from("availability")
      .insert(tables!.flatMap((t) => [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ business_id: r.businessId, resource_id: t.id, weekday, start_time: "11:00", end_time: "23:00" }))))
      .throwOnError();
    const { data: c } = await db.from("contacts").insert({ business_id: r.businessId, display_name: "Gast", source: "website" }).select("id").single().throwOnError();
    const { data: conv } = await db.from("conversations").insert({ business_id: r.businessId, contact_id: c!.id }).select("id").single().throwOnError();

    expect(await send(r.businessId, conv!.id, "Habt ihr morgen um 19 Uhr einen Tisch für 4?")).toBe("replied");
    const reply = (await messagesOf(conv!.id)).at(-1)!.body;
    expect(reply).toContain("freie Zeiten gefunden (Tischreservierung, 4 Personen)");
    // Tisch 1 hat nur 2 Plätze
    expect(reply).toMatch(/^\d\. .*19:00 Uhr · Tisch 2$/m);
    expect(reply).not.toContain("Tisch 1");
  });
});
