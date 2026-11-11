import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDaysYmd, berlinYmd, parseYmd } from "@/lib/time";
import { createBusinessForUser } from "@/server/onboarding/business";
import { availableTools } from "@/tools/conversation";
import { anonDb, cleanupFixtures, createBusinessFixture, serviceDb, TEST_PASSWORD, userDb, type BusinessFixture } from "../support/db";
import { messagesOf, send } from "../support/engine";

/** Aufgabe 35: Stay-Modell – Aufenthalte und Mieten über Kalendertage. */

const today = berlinYmd(new Date());
const day = (offset: number) => addDaysYmd(today, offset);
const dm = (ymd: string) => {
  const { day: d, month } = parseYmd(ymd);
  return `${d}.${month}.`;
};

let a: BusinessFixture;
let b: BusinessFixture;
let roomId: string;
let bikeId: string;
let serviceId: string;

beforeAll(async () => {
  a = await createBusinessFixture("stay-a");
  b = await createBusinessFixture("stay-b");
  const db = serviceDb();
  await db.from("businesses").update({ branch_code: "hotel" }).eq("id", a.businessId).throwOnError();
  const { data: res } = await db
    .from("resources")
    .insert([
      { business_id: a.businessId, name: "Zimmer 1 (Doppel)", kind: "room", capacity: 2 },
      { business_id: a.businessId, name: "E-Bike 1", kind: "vehicle", capacity: 1 },
    ])
    .select("id, kind")
    .throwOnError();
  roomId = res!.find((r) => r.kind === "room")!.id;
  bikeId = res!.find((r) => r.kind === "vehicle")!.id;
  serviceId = a.serviceId;
});

afterAll(cleanupFixtures);

async function contact(fx: BusinessFixture, test = false) {
  const { data } = await serviceDb().from("contacts").insert({ business_id: fx.businessId, display_name: `Gast ${randomUUID().slice(0, 6)}`, source: "website", is_test: test }).select("id").single().throwOnError();
  return data!.id;
}

async function stay(resource: string, from: string, to: string, over: Record<string, unknown> = {}) {
  const { data, error } = await serviceDb().rpc("book_stay", {
    p_business_id: a.businessId,
    p_contact_id: await contact(a),
    p_conversation_id: null as unknown as string,
    p_resource_id: resource,
    p_service_id: serviceId,
    p_from: from,
    p_to: to,
    p_party_size: 1,
    p_idempotency_key: `stay:${randomUUID()}`,
    p_created_by: "staff",
    ...over,
  } as never);
  if (error) throw error;
  return data![0];
}

describe("book_stay", () => {
  it("Übernachtung: Überschneidung → conflict; Anreise am Abreisetag des Vorgängers ist möglich", async () => {
    expect((await stay(roomId, day(20), day(23))).status).toBe("booked");
    expect((await stay(roomId, day(22), day(24))).status).toBe("conflict");
    expect((await stay(roomId, day(18), day(21))).status).toBe("conflict");
    expect((await stay(roomId, day(23), day(25))).status).toBe("booked");
    expect((await stay(roomId, day(19), day(20))).status).toBe("booked");
    const { data } = await serviceDb().from("bookings").select("kind, exclusive, starts_at, ends_at").eq("resource_id", roomId).order("starts_at");
    expect(data!.every((r) => r.kind === "stay" && r.exclusive)).toBe(true);
  });

  it("Grenzen: mindestens eine Nacht, nicht in der Vergangenheit, höchstens 30 Nächte, Personen ≤ Plätze", async () => {
    expect((await stay(roomId, day(40), day(40))).status).toBe("invalid");
    expect((await stay(roomId, day(41), day(40))).status).toBe("invalid");
    expect((await stay(roomId, day(-1), day(2))).status).toBe("too_soon");
    expect((await stay(roomId, day(40), day(75))).status).toBe("too_long");
    expect((await stay(roomId, day(400), day(402))).status).toBe("too_long");
    expect((await stay(roomId, day(40), day(41), { p_party_size: 3 })).status).toBe("too_many");
    expect((await stay(roomId, day(40), day(41), { p_party_size: 2 })).status).toBe("booked");
  });

  it("Tagesmiete: ein einzelner Tag ist möglich; derselbe Tag ist danach belegt", async () => {
    expect((await stay(bikeId, day(5), day(5))).status).toBe("booked");
    expect((await stay(bikeId, day(5), day(6))).status).toBe("conflict");
    expect((await stay(bikeId, day(6), day(7))).status).toBe("booked");
  });

  it("idempotent; fremder Kontakt/Betrieb ungültig; parallel gewinnt genau eine Buchung", async () => {
    const key = `stay:${randomUUID()}`;
    const c = await contact(a);
    const first = await stay(roomId, day(50), day(52), { p_idempotency_key: key, p_contact_id: c });
    expect(first.status).toBe("booked");
    expect(await stay(roomId, day(50), day(52), { p_idempotency_key: key, p_contact_id: c })).toEqual({ status: "already_booked", booking_id: first.booking_id });
    expect((await stay(roomId, day(53), day(54), { p_idempotency_key: key, p_contact_id: c })).status).toBe("idempotency_mismatch");
    expect((await stay(roomId, day(60), day(61), { p_contact_id: b.contactId })).status).toBe("invalid");
    expect((await stay(roomId, day(60), day(61), { p_business_id: b.businessId })).status).toBe("invalid");
    const results = await Promise.all(Array.from({ length: 5 }, () => stay(roomId, day(70), day(72))));
    expect(results.filter((r) => r.status === "booked")).toHaveLength(1);
    expect(results.filter((r) => r.status === "conflict")).toHaveLength(4);
  });

  it("Testbuchung blockiert nichts Echtes, darf aber keinen echten Aufenthalt überlagern", async () => {
    const t = await contact(a, true);
    expect((await stay(roomId, day(80), day(82), { p_contact_id: t })).status).toBe("booked");
    expect((await stay(roomId, day(80), day(82))).status).toBe("booked");
    expect((await stay(roomId, day(81), day(83), { p_contact_id: await contact(a, true) })).status).toBe("conflict");
  });

  it("nur die Service-Rolle darf buchen", async () => {
    const args = { p_business_id: a.businessId, p_contact_id: a.contactId, p_conversation_id: a.conversationId, p_resource_id: roomId, p_service_id: serviceId, p_from: day(90), p_to: day(91), p_party_size: 1, p_idempotency_key: `x:${randomUUID()}`, p_created_by: "staff" };
    expect((await (await userDb(a.ownerEmail)).rpc("book_stay", args)).error).not.toBeNull();
    expect((await anonDb().rpc("book_stay", args)).error).not.toBeNull();
  });
});

describe("Werkzeuge im Stay-Modell", () => {
  it("find_stay statt find_availability; Auswahl und Buchung bleiben", () => {
    const tools = availableTools({ bookingModel: "stay", membershipFlow: false });
    expect(tools).toEqual(expect.arrayContaining(["find_stay", "select_slot", "create_booking"]));
    expect(tools).not.toContain("find_availability");
    expect(availableTools({ bookingModel: "slot", membershipFlow: false })).not.toContain("find_stay");
    expect(availableTools({ bookingModel: "lead", membershipFlow: false })).not.toContain("find_stay");
  });
});

describe("Jedes Stay-Paket ist nach der Selbstregistrierung buchbar", () => {
  const email = `stay-packages-${randomUUID().slice(0, 8)}@test.invalid`;
  let userId: string;
  const created: string[] = [];
  beforeAll(async () => {
    const { data, error } = await serviceDb().auth.admin.createUser({ email, password: TEST_PASSWORD, email_confirm: true });
    if (error) throw error;
    userId = data.user.id;
  });
  afterAll(async () => {
    const db = serviceDb();
    if (created.length) await db.from("businesses").delete().in("id", created);
    await db.from("billing_accounts").delete().eq("owner_user_id", userId);
    await db.auth.admin.deleteUser(userId);
  });

  it("Zeitraum nennen → Einheit wählen → bestätigen → Buchung mit Zeitraum in der Datenbank", async () => {
    const db = serviceDb();
    const { data: packages } = await db.from("branch_packages").select("code, name, resources").eq("booking_model", "stay").eq("active", true).order("sort").throwOnError();
    expect(packages!.map((p) => p.code)).toEqual(expect.arrayContaining(["hotel", "ferienwohnung", "autovermietung", "verleih"]));
    const failures: string[] = [];
    for (const pkg of packages!) {
      const r = await createBusinessForUser(db as never, { userId, displayName: "Test Inhaber", businessName: `Test ${pkg.name}`, planCode: "start", branchCode: pkg.code });
      if (!r.ok) {
        failures.push(`${pkg.code}: Anlage fehlgeschlagen`);
        continue;
      }
      const businessId = (r as { businessId: string }).businessId;
      created.push(businessId);
      const { data: ct } = await db.from("contacts").insert({ business_id: businessId, display_name: "Testgast", source: "website" }).select("id").single().throwOnError();
      const { data: conv } = await db.from("conversations").insert({ business_id: businessId, contact_id: ct!.id }).select("id").single().throwOnError();
      const last = async () => (await messagesOf(conv!.id)).at(-1)!.body;
      const from = day(10);
      const to = day(12);

      await send(businessId, conv!.id, `Habt ihr vom ${dm(from)} bis ${dm(to)} etwas frei?`);
      const offer = await last();
      if (!/ist frei/.test(offer)) {
        failures.push(`${pkg.code}: kein Vorschlag – „${offer.slice(0, 160)}“`);
        continue;
      }
      // Ein Vorschlag → „Ja“ merkt vor; mehrere → Nummer
      await send(businessId, conv!.id, /Antworte einfach mit der Nummer/.test(offer) ? "1" : "Ja");
      const confirm = await last();
      if (!/Soll ich das verbindlich/.test(confirm)) {
        failures.push(`${pkg.code}: keine Rückfrage – „${confirm.slice(0, 160)}“`);
        continue;
      }
      await send(businessId, conv!.id, "Ja");
      const done = await last();
      const { data: bookings } = await db.from("bookings").select("status, kind, starts_at, ends_at").eq("business_id", businessId).eq("contact_id", ct!.id);
      const ok = /ist bestätigt/.test(done) && bookings?.length === 1 && bookings[0].kind === "stay" && berlinYmd(new Date(bookings[0].starts_at)) === from && berlinYmd(new Date(bookings[0].ends_at)) === to;
      if (!ok) failures.push(`${pkg.code}: nicht gebucht – „${done.slice(0, 160)}“ (${JSON.stringify(bookings)})`);
      await db.from("businesses").delete().eq("id", businessId).throwOnError();
    }
    expect(failures).toEqual([]);
  }, 120_000);
});

describe("Hotel im Chat", () => {
  let hotel: string;
  const email = `stay-hotel-${randomUUID().slice(0, 8)}@test.invalid`;
  let userId: string;
  beforeAll(async () => {
    const db = serviceDb();
    const { data, error } = await db.auth.admin.createUser({ email, password: TEST_PASSWORD, email_confirm: true });
    if (error) throw error;
    userId = data.user.id;
    const r = await createBusinessForUser(db as never, { userId, displayName: "Test Inhaber", businessName: "Test Hotel Chat", planCode: "start", branchCode: "hotel" });
    hotel = (r as { businessId: string }).businessId;
  });
  afterAll(async () => {
    const db = serviceDb();
    await db.from("businesses").delete().eq("id", hotel);
    await db.from("billing_accounts").delete().eq("owner_user_id", userId);
    await db.auth.admin.deleteUser(userId);
  });
  const open = async () => {
    const db = serviceDb();
    const { data: ct } = await db.from("contacts").insert({ business_id: hotel, display_name: "Gast", source: "website" }).select("id").single().throwOnError();
    const { data: conv } = await db.from("conversations").insert({ business_id: hotel, contact_id: ct!.id }).select("id").single().throwOnError();
    return { contactId: ct!.id, conversationId: conv!.id, last: async () => (await messagesOf(conv!.id)).at(-1)!.body };
  };

  it("Doppelzimmer für 2: nur Doppelzimmer werden angeboten; Wahl über den Namen; belegtes Zimmer fehlt beim nächsten Gast", async () => {
    const from = day(14);
    const to = day(16);
    const first = await open();
    await send(hotel, first.conversationId, `Habt ihr vom ${dm(from)} bis ${dm(to)} ein Doppelzimmer für 2 Personen frei?`);
    const offer = await first.last();
    expect(offer).toMatch(/\(2 Nächte\) für 2 Personen ist frei:/);
    expect(offer).toContain("Zimmer 102 (Doppel)");
    expect(offer).toContain("Zimmer 103 (Doppel)");
    expect(offer).not.toContain("Einzel");
    expect(offer).not.toContain("Familie");
    await send(hotel, first.conversationId, "1");
    expect(await first.last()).toMatch(/Zur Bestätigung:\n• Zimmer 102 \(Doppel\)\n• .*\(2 Nächte\)\n• 2 Personen/);
    await send(hotel, first.conversationId, "Ja");
    expect(await first.last()).toMatch(/Erledigt – Zimmer 102 \(Doppel\), .*\(2 Nächte\), ist bestätigt/);

    const second = await open();
    await send(hotel, second.conversationId, `Doppelzimmer vom ${dm(from)} bis ${dm(to)} für 2`);
    const next = await second.last();
    expect(next).toContain("Zimmer 103 (Doppel)");
    expect(next).not.toContain("Zimmer 102");
  });

  it("nur ein Datum → fragt nach der Abreise; Vergangenheit und Wissensfragen werden richtig behandelt", async () => {
    const c = await open();
    await send(hotel, c.conversationId, "Habt ihr morgen ein Zimmer frei?");
    expect(await c.last()).toMatch(/Und bis wann\?/);
    await send(hotel, c.conversationId, `von morgen bis ${dm(day(3))}`);
    expect(await c.last()).toMatch(/\(2 Nächte\) ist frei/);

    const k = await open();
    await send(hotel, k.conversationId, "Wann ist Check-in?");
    expect(await k.last()).not.toMatch(/ist frei|Zeitraum/);
    await send(hotel, k.conversationId, "Ich möchte ein Zimmer buchen");
    expect(await k.last()).toMatch(/Für welchen Zeitraum\?/);
  });

  it("zu viele Personen für eine Einheit → Team", async () => {
    const c = await open();
    await send(hotel, c.conversationId, `Wir sind 9 Personen, vom ${dm(day(30))} bis ${dm(day(32))}`);
    expect(await c.last()).toMatch(/Höchstens 4 Personen je Einheit[\s\S]*Team verbinden/);
  });
});
