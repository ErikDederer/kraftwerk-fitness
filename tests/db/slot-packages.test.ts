import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createBusinessForUser } from "@/server/onboarding/business";
import { serviceDb, TEST_PASSWORD } from "../support/db";
import { messagesOf, send } from "../support/engine";

/**
 * Aufgabe 33: Jedes Slot-Paket ist nach der Selbstregistrierung sofort buchbar –
 * Betrieb anlegen → im Chat Zeit nennen → Vorschlag wählen → bestätigen → Buchung in der Datenbank.
 * Die Pakete kommen aus der Datenbank; ein neues Slot-Paket wird automatisch mitgeprüft.
 */

const email = `slot-packages-${randomUUID().slice(0, 8)}@test.invalid`;
let userId: string;
const businesses: string[] = [];
let packages: { code: string; name: string }[] = [];

beforeAll(async () => {
  const db = serviceDb();
  const { data, error } = await db.auth.admin.createUser({ email, password: TEST_PASSWORD, email_confirm: true });
  if (error) throw error;
  userId = data.user.id;
  const { data: pk } = await db.from("branch_packages").select("code, name").eq("booking_model", "slot").eq("active", true).order("sort").throwOnError();
  packages = pk ?? [];
});

afterAll(async () => {
  const db = serviceDb();
  if (businesses.length) await db.from("businesses").delete().in("id", businesses);
  await db.from("billing_accounts").delete().eq("owner_user_id", userId);
  await db.auth.admin.deleteUser(userId);
});

describe("Slot-Pakete", () => {
  it("es gibt mindestens Beauty, Tattoo, Restaurant und Werkstatt", () => {
    const codes = packages.map((p) => p.code);
    expect(codes).toEqual(expect.arrayContaining(["friseur", "kosmetik", "tattoo", "restaurant", "werkstatt"]));
  });

  it("jedes Paket: anlegen und im Chat bis zur bestätigten Buchung", async () => {
    const db = serviceDb();
    const failures: string[] = [];
    for (const pkg of packages) {
      const r = await createBusinessForUser(db as never, { userId, displayName: "Test Inhaber", businessName: `Test ${pkg.name}`, planCode: "start", branchCode: pkg.code });
      if (!r.ok) {
        failures.push(`${pkg.code}: Anlage fehlgeschlagen`);
        continue;
      }
      const businessId = (r as { businessId: string }).businessId;
      businesses.push(businessId);
      const { data: contact } = await db.from("contacts").insert({ business_id: businessId, display_name: "Testkundin", source: "website" }).select("id").single().throwOnError();
      const { data: conv } = await db.from("conversations").insert({ business_id: businessId, contact_id: contact!.id }).select("id").single().throwOnError();
      const last = async () => (await messagesOf(conv!.id)).at(-1)!.body;

      await send(businessId, conv!.id, "Ich möchte nächste Woche nachmittags einen Termin buchen.");
      const offer = await last();
      if (!/freie Zeiten gefunden/.test(offer)) {
        failures.push(`${pkg.code}: keine Vorschläge – „${offer.slice(0, 140)}“`);
        continue;
      }
      await send(businessId, conv!.id, "1");
      const confirm = await last();
      if (!/Soll ich das verbindlich/.test(confirm)) {
        failures.push(`${pkg.code}: keine Rückfrage – „${confirm.slice(0, 140)}“`);
        continue;
      }
      await send(businessId, conv!.id, "Ja");
      const done = await last();
      const { data: bookings } = await db.from("bookings").select("status, party_size").eq("business_id", businessId).eq("contact_id", contact!.id);
      if (!/ist bestätigt/.test(done) || bookings?.length !== 1 || bookings[0].status !== "confirmed") {
        failures.push(`${pkg.code}: nicht gebucht – „${done.slice(0, 140)}“ (${bookings?.length ?? 0} Buchungen)`);
      }
      // Höchstens 10 Betriebe je Konto → nach jedem Paket aufräumen
      await db.from("businesses").delete().eq("id", businessId).throwOnError();
    }
    expect(failures).toEqual([]);
  }, 120_000);
});
