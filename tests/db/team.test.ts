import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anonDb, cleanupFixtures, createBusinessFixture, serviceDb, TEST_PASSWORD, userDb, type BusinessFixture } from "../support/db";

let a: BusinessFixture;
let b: BusinessFixture;
const extraUsers: string[] = [];

beforeAll(async () => {
  a = await createBusinessFixture("team-a");
  b = await createBusinessFixture("team-b");
});
afterAll(async () => {
  for (const id of extraUsers) await serviceDb().auth.admin.deleteUser(id);
  await cleanupFixtures();
});

async function newUser(email: string) {
  const { data, error } = await serviceDb().auth.admin.createUser({ email, password: TEST_PASSWORD, email_confirm: true });
  if (error) throw error;
  extraUsers.push(data.user.id);
  return data.user.id;
}

const mail = (label: string) => `invite-${label}-${randomUUID().slice(0, 8)}@test.invalid`;

describe("Team einladen", () => {
  it("Inhaber·in lädt ein, Person nimmt mit der eingeladenen Adresse an und ist im Team", async () => {
    const owner = await userDb(a.ownerEmail);
    const email = mail("ok");
    const { data } = await owner.rpc("staff_invite_member", { p_business_id: a.businessId, p_email: email.toUpperCase(), p_role: "admin" }).throwOnError();
    const token = data![0].token;
    expect(token).toMatch(/^[0-9a-f]{64}$/);

    // Vorschau auch ohne Anmeldung, aber ohne Hash
    const { data: preview } = await anonDb().rpc("staff_invitation_preview", { p_token: token });
    expect(preview?.[0]).toMatchObject({ email, role: "admin", state: "open" });
    const { data: list } = await owner.from("staff_invitations").select("email, role").eq("business_id", a.businessId).eq("email", email);
    expect(list).toEqual([{ email, role: "admin" }]);
    expect((await owner.from("staff_invitations").select("token_hash").eq("business_id", a.businessId)).error).not.toBeNull();

    const uid = await newUser(email);
    const invited = await userDb(email);
    const { data: businessId } = await invited.rpc("accept_staff_invitation", { p_token: token, p_display_name: "Ina Neu" }).throwOnError();
    expect(businessId).toBe(a.businessId);
    const { data: m } = await serviceDb().from("staff_memberships").select("role, display_name").eq("business_id", a.businessId).eq("user_id", uid).single();
    expect(m).toEqual({ role: "admin", display_name: "Ina Neu" });
    // Einmalig
    expect((await invited.rpc("accept_staff_invitation", { p_token: token, p_display_name: "Ina" })).error).not.toBeNull();
    expect((await anonDb().rpc("staff_invitation_preview", { p_token: token })).data?.[0]?.state).toBe("accepted");
  });

  it("andere E-Mail-Adresse, abgelaufen oder zurückgezogen → nicht annehmbar", async () => {
    const owner = await userDb(a.ownerEmail);
    const { data } = await owner.rpc("staff_invite_member", { p_business_id: a.businessId, p_email: mail("x"), p_role: "staff" }).throwOnError();
    const token = data![0].token;
    const other = mail("other");
    await newUser(other);
    expect((await (await userDb(other)).rpc("accept_staff_invitation", { p_token: token, p_display_name: "X" })).error?.code).toBe("42501");

    await serviceDb().from("staff_invitations").update({ expires_at: new Date(Date.now() - 1000).toISOString() }).eq("id", data![0].invitation_id).throwOnError();
    expect((await anonDb().rpc("staff_invitation_preview", { p_token: token })).data?.[0]?.state).toBe("expired");

    const { data: d2 } = await owner.rpc("staff_invite_member", { p_business_id: a.businessId, p_email: mail("rev"), p_role: "staff" }).throwOnError();
    await owner.rpc("staff_revoke_invitation", { p_invitation_id: d2![0].invitation_id }).throwOnError();
    expect((await anonDb().rpc("staff_invitation_preview", { p_token: d2![0].token })).data?.[0]?.state).toBe("revoked");
  });

  it("nur Inhaber·in/Admin des eigenen Studios; keine Doppel-Einladung bestehender Mitglieder; Tabelle nicht direkt beschreibbar", async () => {
    const staff = await userDb(a.staffEmail);
    expect((await staff.rpc("staff_invite_member", { p_business_id: a.businessId, p_email: mail("s"), p_role: "staff" })).error).not.toBeNull();
    const foreign = await userDb(b.ownerEmail);
    expect((await foreign.rpc("staff_invite_member", { p_business_id: a.businessId, p_email: mail("f"), p_role: "staff" })).error).not.toBeNull();
    expect((await anonDb().rpc("staff_invite_member", { p_business_id: a.businessId, p_email: mail("n"), p_role: "staff" })).error).not.toBeNull();
    const owner = await userDb(a.ownerEmail);
    expect((await owner.rpc("staff_invite_member", { p_business_id: a.businessId, p_email: mail("o"), p_role: "owner" })).error).not.toBeNull();
    expect((await owner.rpc("staff_invite_member", { p_business_id: a.businessId, p_email: a.staffEmail, p_role: "staff" })).error?.code).toBe("23505");
    const direct = await owner
      .from("staff_invitations")
      .insert({ business_id: a.businessId, email: mail("d"), role: "admin", token_hash: "0".repeat(64) })
      .select("id");
    expect(direct.error).not.toBeNull();
    // Team-Mitglieder sehen keine Einladungen
    const { data: seen } = await staff.from("staff_invitations").select("id").eq("business_id", a.businessId);
    expect(seen ?? []).toHaveLength(0);
    // Konto-Abfrage nur für die Service-Rolle
    expect((await owner.rpc("staff_invitation_account", { p_token: "0".repeat(64) })).error).not.toBeNull();
  });
});

describe("Team: Mitglied entfernen", () => {
  it("Inhaber·in entfernt Team-Mitglied; übernommene Gespräche gehen zurück ans Team", async () => {
    const c = await createBusinessFixture("team-rm");
    const db = serviceDb();
    await db.from("conversations").update({ status: "team_active", assigned_user_id: c.staffId }).eq("id", c.conversationId).throwOnError();
    const owner = await userDb(c.ownerEmail);
    await owner.rpc("staff_remove_member", { p_business_id: c.businessId, p_user_id: c.staffId }).throwOnError();
    const { data: m } = await db.from("staff_memberships").select("id").eq("business_id", c.businessId).eq("user_id", c.staffId);
    expect(m ?? []).toHaveLength(0);
    const { data: conv } = await db.from("conversations").select("status, assigned_user_id, handoff_reason").eq("id", c.conversationId).single();
    expect(conv).toMatchObject({ status: "team_required", assigned_user_id: null });
    // Entferntes Mitglied sieht keine Studiodaten mehr
    const removed = await userDb(c.staffEmail);
    const { data: contacts } = await removed.from("contacts").select("id").eq("business_id", c.businessId);
    expect(contacts ?? []).toHaveLength(0);
  });

  it("Inhaber·in und man selbst können nicht entfernt werden; Team darf nicht entfernen", async () => {
    const owner = await userDb(a.ownerEmail);
    expect((await owner.rpc("staff_remove_member", { p_business_id: a.businessId, p_user_id: a.ownerId })).error).not.toBeNull();
    const staff = await userDb(a.staffEmail);
    expect((await staff.rpc("staff_remove_member", { p_business_id: a.businessId, p_user_id: a.ownerId })).error).not.toBeNull();
    expect((await (await userDb(b.ownerEmail)).rpc("staff_remove_member", { p_business_id: a.businessId, p_user_id: a.staffId })).error).not.toBeNull();
    const { data } = await serviceDb().from("staff_memberships").select("id").eq("business_id", a.businessId);
    expect((data ?? []).length).toBeGreaterThanOrEqual(2);
  });
});
