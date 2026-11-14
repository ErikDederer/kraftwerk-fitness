import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cleanupFixtures, createBusinessFixture, serviceDb, TEST_PASSWORD, userDb, type BusinessFixture } from "../support/db";
import { totp } from "../support/totp";

/** Aufgabe 59: Zwei-Faktor-Anmeldung – mit bestätigtem Faktor reicht das Passwort allein nicht mehr für Betriebsdaten. */

let a: BusinessFixture;
beforeAll(async () => {
  a = await createBusinessFixture("mfa");
});
afterAll(cleanupFixtures);

const visible = async (db: Awaited<ReturnType<typeof userDb>>) => ({
  businesses: (await db.from("businesses").select("id").eq("id", a.businessId)).data?.length ?? 0,
  conversations: (await db.from("conversations").select("id").eq("business_id", a.businessId)).data?.length ?? 0,
  contacts: (await db.from("contacts").select("id").eq("business_id", a.businessId)).data?.length ?? 0,
});

describe("Zwei-Faktor-Anmeldung", () => {
  it("RFC-6238-Testvektor (SHA-1): der Testgenerator stimmt", () => {
    // Geheimnis „12345678901234567890“ in Base32, Zeitpunkt 59 s → 94287082 (letzte 6 Ziffern)
    expect(totp("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", 59_000)).toBe("287082");
  });

  it("ohne Faktor: Zugriff wie bisher; unbestätigter Faktor ändert nichts", async () => {
    const owner = await userDb(a.ownerEmail, TEST_PASSWORD);
    expect(await visible(owner)).toEqual({ businesses: 1, conversations: 1, contacts: 1 });
    const { data, error } = await owner.auth.mfa.enroll({ factorType: "totp", friendlyName: "noch nicht bestätigt" });
    expect(error).toBeNull();
    expect(await visible(owner)).toEqual({ businesses: 1, conversations: 1, contacts: 1 });
    await owner.auth.mfa.unenroll({ factorId: data!.id });
  });

  it("mit bestätigtem Faktor: Passwort allein sieht nichts und ändert nichts; nach dem Code ist alles da", async () => {
    const owner = await userDb(a.ownerEmail, TEST_PASSWORD);
    const { data: enrolled } = await owner.auth.mfa.enroll({ factorType: "totp", friendlyName: "Test" });
    const secret = enrolled!.totp.secret;
    expect((await owner.auth.mfa.challengeAndVerify({ factorId: enrolled!.id, code: "000000" })).error).not.toBeNull();
    expect((await owner.auth.mfa.challengeAndVerify({ factorId: enrolled!.id, code: totp(secret) })).error).toBeNull();
    // die Sitzung, die den Code bestätigt hat, arbeitet weiter
    expect(await visible(owner)).toEqual({ businesses: 1, conversations: 1, contacts: 1 });

    // neue Anmeldung nur mit Passwort (z. B. gestohlenes Passwort)
    const passwordOnly = await userDb(a.ownerEmail, TEST_PASSWORD);
    expect((await passwordOnly.auth.mfa.getAuthenticatorAssuranceLevel()).data).toMatchObject({ currentLevel: "aal1", nextLevel: "aal2" });
    expect(await visible(passwordOnly)).toEqual({ businesses: 0, conversations: 0, contacts: 0 });
    await passwordOnly.from("businesses").update({ assistant_enabled: false }).eq("id", a.businessId);
    await passwordOnly.from("knowledge_items").update({ content: "manipuliert" }).eq("business_id", a.businessId);
    expect((await passwordOnly.rpc("staff_cancel_booking", { p_booking_id: a.conversationId })).error).not.toBeNull();
    const svc = serviceDb();
    expect((await svc.from("businesses").select("assistant_enabled").eq("id", a.businessId).single()).data!.assistant_enabled).toBe(true);
    expect((await svc.from("knowledge_items").select("content").eq("business_id", a.businessId).eq("key", "pricing").single()).data!.content).toBe("Test 10 €");

    // mit Code: Zugriff
    expect((await passwordOnly.auth.mfa.challengeAndVerify({ factorId: enrolled!.id, code: totp(secret) })).error).toBeNull();
    expect((await passwordOnly.auth.mfa.getAuthenticatorAssuranceLevel()).data).toMatchObject({ currentLevel: "aal2" });
    expect(await visible(passwordOnly)).toEqual({ businesses: 1, conversations: 1, contacts: 1 });

    // Kolleg·innen ohne Faktor sind nicht betroffen
    const staff = await userDb(a.staffEmail, TEST_PASSWORD);
    expect(await visible(staff)).toEqual({ businesses: 1, conversations: 1, contacts: 1 });

    // Ausschalten geht nur aus einer bestätigten Sitzung
    const fresh = await userDb(a.ownerEmail, TEST_PASSWORD);
    expect((await fresh.auth.mfa.unenroll({ factorId: enrolled!.id })).error).not.toBeNull();
    expect((await passwordOnly.auth.mfa.unenroll({ factorId: enrolled!.id })).error).toBeNull();
    expect(await visible(await userDb(a.ownerEmail, TEST_PASSWORD))).toEqual({ businesses: 1, conversations: 1, contacts: 1 });
  });
});
