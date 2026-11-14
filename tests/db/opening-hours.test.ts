import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { berlinToUtc } from "@/lib/time";
import { loadOpeningSetup } from "@/server/opening";
import { anonDb, cleanupFixtures, createBusinessFixture, serviceDb, TEST_PASSWORD, userDb, type BusinessFixture } from "../support/db";
import { messagesOf, send } from "../support/engine";

/** Aufgabe 52: Öffnungszeiten, Feiertage, Betriebsferien – ehrliche Erwartung in Übergabe und Auskunft. */

let a: BusinessFixture;
let b: BusinessFixture;

beforeAll(async () => {
  a = await createBusinessFixture("open-a");
  b = await createBusinessFixture("open-b");
  const db = serviceDb();
  // Montag bis Freitag 9–18 Uhr, Bayern, an Feiertagen geschlossen
  await db.from("opening_hours").insert([1, 2, 3, 4, 5].map((weekday) => ({ business_id: a.businessId, weekday, opens: "09:00", closes: "18:00" }))).throwOnError();
  await db.from("businesses").update({ federal_state: "BY" }).eq("id", a.businessId).throwOnError();
  await db.from("closures").insert({ business_id: a.businessId, date_from: "2027-08-02", date_to: "2027-08-15", label: "Sommerpause" }).throwOnError();
  await db.from("knowledge_items").insert({ business_id: a.businessId, key: "opening_hours", title: "Öffnungszeiten", content: "Mo–Fr 9–18 Uhr" }).throwOnError();
});
afterAll(cleanupFixtures);

async function guest(fx: BusinessFixture = a) {
  const db = serviceDb();
  const { data: contact } = await db.from("contacts").insert({ business_id: fx.businessId, display_name: `Gast ${randomUUID().slice(0, 6)}`, source: "website" }).select("id").single().throwOnError();
  const { data: conv } = await db.from("conversations").insert({ business_id: fx.businessId, contact_id: contact!.id, channel: "web" }).select("id").single().throwOnError();
  return conv!.id;
}
const at = (ymd: string, hm: string) => ({ now: () => berlinToUtc(ymd, hm) });
const lastAssistant = async (id: string) => (await messagesOf(id)).filter((m) => m.role === "assistant").at(-1)!.body;

describe("Übergabe nennt, wann das Team da ist", () => {
  it("während der Öffnungszeit", async () => {
    const c = await guest();
    expect(await send(a.businessId, c, "Ich möchte bitte mit einem Menschen sprechen", at("2026-11-11", "12:00"))).toBe("handed_off");
    expect(await lastAssistant(c)).toMatch(/Jemand meldet sich hier im Chat bei dir\. Wir sind gerade da \(bis 18:00 Uhr\)\.$/);
  });

  it("abends: morgen; am Freitagabend: Montag", async () => {
    const c = await guest();
    await send(a.businessId, c, "Ich möchte bitte mit einem Menschen sprechen", at("2026-11-11", "19:30"));
    expect(await lastAssistant(c)).toMatch(/Gerade ist geschlossen – wir sind morgen ab 09:00 Uhr wieder für dich da\.$/);
    const c2 = await guest();
    await send(a.businessId, c2, "Ich möchte bitte mit einem Menschen sprechen", at("2026-11-13", "19:30"));
    expect(await lastAssistant(c2)).toMatch(/wir sind am Montag ab 09:00 Uhr wieder für dich da\.$/);
  });

  it("Feiertag des Bundeslands (Heilige Drei Könige in Bayern) und Betriebsferien", async () => {
    const c = await guest();
    // 6.1.2027 ist ein Mittwoch
    await send(a.businessId, c, "Ich möchte bitte mit einem Menschen sprechen", at("2027-01-06", "10:00"));
    expect(await lastAssistant(c)).toMatch(/Gerade ist geschlossen – wir sind morgen ab 09:00 Uhr wieder für dich da\.$/);
    const c2 = await guest();
    await send(a.businessId, c2, "Ich möchte bitte mit einem Menschen sprechen", at("2027-08-04", "10:00"));
    expect(await lastAssistant(c2)).toMatch(/wir sind am Montag, 16\. August, ab 09:00 Uhr wieder für dich da\.$/);
  });

  it("andere Sprache: Erwartung in der Sprache der Kundin", async () => {
    const c = await guest();
    await send(a.businessId, c, "Hello, do you offer gift vouchers for my sister?", at("2026-11-13", "19:30"));
    await send(a.businessId, c, "Yes please", at("2026-11-13", "19:31"));
    expect(await lastAssistant(c)).toMatch(/Someone will get back to you here in the chat\. We're closed right now and will be back on 16\.11\. at 09:00\.$/);
  });

  it("ohne hinterlegte Zeiten bleibt der allgemeine Text", async () => {
    const c = await guest(b);
    await send(b.businessId, c, "Ich möchte bitte mit einem Menschen sprechen", at("2026-11-11", "19:30"));
    expect(await lastAssistant(c)).toMatch(/in der Regel während unserer Öffnungszeiten\.$/);
  });

  it("Assistentin ausgeschaltet: Eingangsbestätigung mit Erwartung", async () => {
    await serviceDb().from("businesses").update({ assistant_enabled: false }).eq("id", a.businessId).throwOnError();
    const c = await guest();
    await send(a.businessId, c, "Hallo, ist da jemand?", at("2026-11-11", "19:30"));
    expect(await lastAssistant(c)).toMatch(/Unser Team meldet sich hier im Chat bei dir\. Gerade ist geschlossen – wir sind morgen ab 09:00 Uhr wieder für dich da\.$/);
    await serviceDb().from("businesses").update({ assistant_enabled: true }).eq("id", a.businessId).throwOnError();
  });
});

describe("Auskunft zu Öffnungszeiten", () => {
  it("Wissen plus Stand vom Server: jetzt geöffnet / geschlossen, kommende Feiertage", async () => {
    const c = await guest();
    await send(a.businessId, c, "Wann habt ihr geöffnet?", at("2026-12-23", "12:00"));
    const body = await lastAssistant(c);
    expect(body).toMatch(/Mo–Fr 9–18 Uhr/);
    expect(body).toMatch(/Stand jetzt: geöffnet bis 18:00 Uhr\./);
    expect(body).toMatch(/Geschlossen in den nächsten Wochen: 25\.12\. \(1\. Weihnachtstag\), 1\.1\. \(Neujahr\), 6\.1\. \(Heilige Drei Könige\)/);
  });

  it("leerer Wissensbaustein: Wochenübersicht aus den strukturierten Zeiten", async () => {
    await serviceDb().from("knowledge_items").update({ content: "" }).eq("business_id", a.businessId).eq("key", "opening_hours").throwOnError();
    const c = await guest();
    await send(a.businessId, c, "Wann habt ihr geöffnet?", at("2026-11-14", "12:00"));
    const body = await lastAssistant(c);
    expect(body).toMatch(/Montag: 09:00–18:00 Uhr\n/);
    expect(body).toMatch(/Samstag: geschlossen/);
    expect(body).toMatch(/Stand jetzt: geschlossen – wieder geöffnet am Montag ab 09:00 Uhr\./);
  });
});

describe("Zugriff", () => {
  it("Team liest eigene Zeiten und Schließtage, schreibt aber nicht direkt; fremde Betriebe und Anonyme sehen nichts", async () => {
    const staff = await userDb(a.staffEmail, TEST_PASSWORD);
    const owner = await userDb(a.ownerEmail, TEST_PASSWORD);
    const other = await userDb(b.ownerEmail, TEST_PASSWORD);
    expect((await staff.from("opening_hours").select("id").eq("business_id", a.businessId)).data).toHaveLength(5);
    expect((await staff.from("closures").select("label").eq("business_id", a.businessId)).data).toEqual([{ label: "Sommerpause" }]);
    expect((await other.from("opening_hours").select("id").eq("business_id", a.businessId)).data).toHaveLength(0);
    expect((await other.from("closures").select("id").eq("business_id", a.businessId)).data).toHaveLength(0);
    expect((await anonDb().from("opening_hours").select("id")).data ?? []).toHaveLength(0);
    expect((await anonDb().from("closures").select("id")).data ?? []).toHaveLength(0);

    for (const client of [staff, owner, other]) {
      expect((await client.from("opening_hours").insert({ business_id: a.businessId, weekday: 6, opens: "10:00", closes: "12:00" }).select("id")).error).not.toBeNull();
      expect((await client.from("closures").insert({ business_id: a.businessId, date_from: "2027-01-01", date_to: "2027-01-02" }).select("id")).error).not.toBeNull();
      await client.from("opening_hours").delete().eq("business_id", a.businessId);
      await client.from("closures").delete().eq("business_id", a.businessId);
    }
    const setup = await loadOpeningSetup(serviceDb() as never, a.businessId);
    expect(setup.rules).toHaveLength(5);
    expect(setup).toMatchObject({ state: "BY", closedOnHolidays: true, closures: [{ from: "2027-08-02", to: "2027-08-15", label: "Sommerpause" }] });
    expect((await owner.from("businesses").select("federal_state, closed_on_holidays").eq("id", a.businessId).single()).data).toEqual({ federal_state: "BY", closed_on_holidays: true });
  });

  it("ungültige Werte lehnt die Datenbank ab", async () => {
    const db = serviceDb();
    expect((await db.from("opening_hours").insert({ business_id: a.businessId, weekday: 8, opens: "10:00", closes: "12:00" })).error).not.toBeNull();
    expect((await db.from("opening_hours").insert({ business_id: a.businessId, weekday: 1, opens: "12:00", closes: "10:00" })).error).not.toBeNull();
    expect((await db.from("closures").insert({ business_id: a.businessId, date_from: "2027-02-02", date_to: "2027-02-01" })).error).not.toBeNull();
    expect((await db.from("businesses").update({ federal_state: "XX" }).eq("id", a.businessId)).error).not.toBeNull();
  });
});
