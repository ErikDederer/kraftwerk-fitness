import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loginProblem, membershipKinds, visibleOnInstance, LOGIN_DEMO_ACCOUNT_IN_PRODUCTION, LOGIN_REAL_ACCOUNT_IN_DEMO } from "@/server/auth/instance";
import { inScope, loadBusinessScope } from "@/server/business-scope";
import { applyDemoSeed } from "@/server/demo/apply-seed";
import { BRANCH_DEMO_IDS } from "@/server/demo/branch-demos";
import { DEMO_BUSINESS_2_ID, DEMO_BUSINESS_ID, DEMO_OWNER_EMAIL } from "@/server/demo/seed-data";
import { createBusinessForUser } from "@/server/onboarding/business";
import { runSchedulerTick, SCHEDULER_JOBS } from "@/server/scheduler/tick";
import { cleanupFixtures, createBusinessFixture, serviceDb, type BusinessFixture } from "../support/db";
import { messagesOf, testConfig } from "../support/engine";

/** Ein Supabase-Projekt für Demo und Echtbetrieb: Kennzeichen, Planer, Anmeldung, Reset. */

const DEMO_IDS = [DEMO_BUSINESS_ID, DEMO_BUSINESS_2_ID, ...BRANCH_DEMO_IDS];
const production = { ...testConfig(), mode: "connected" as const, isDemo: false, businessScope: undefined };
const demo = { ...testConfig(), isDemo: true, businessScope: undefined };
const PASSWORD = process.env.SEED_STAFF_PASSWORD ?? "tresen-demo-2026";
const HOUR = 3_600_000;
let real: BusinessFixture;
let fake: BusinessFixture;

beforeAll(async () => {
  real = await createBusinessFixture("iso-real");
  fake = await createBusinessFixture("iso-demo");
  await serviceDb().from("businesses").update({ is_demo: true }).eq("id", fake.businessId).throwOnError();
});
afterAll(async () => {
  await cleanupFixtures();
  // Demo-Daten wieder im Ausgangszustand für die übrigen Tests
  await applyDemoSeed(serviceDb() as never, { now: new Date(), staffPassword: PASSWORD });
});

describe("Kennzeichen is_demo", () => {
  it("alle Demo-Betriebe sind gekennzeichnet, neue Betriebe nicht – außer sie entstehen auf der Demo-Instanz", async () => {
    const { data } = await serviceDb().from("businesses").select("id, is_demo").in("id", DEMO_IDS);
    expect(data).toHaveLength(DEMO_IDS.length);
    expect(data!.every((b) => b.is_demo)).toBe(true);
    expect((await serviceDb().from("businesses").select("is_demo").eq("id", real.businessId).single()).data!.is_demo).toBe(false);

    const { data: user } = await serviceDb().auth.admin.createUser({ email: `iso-${randomUUID().slice(0, 8)}@test.invalid`, password: PASSWORD, email_confirm: true });
    const prod = await createBusinessForUser(serviceDb() as never, { userId: user.user!.id, displayName: "A", businessName: "Echt GmbH", planCode: "start", branchCode: "friseur" });
    const inDemo = await createBusinessForUser(serviceDb() as never, { userId: user.user!.id, displayName: "A", businessName: "Demo-Anmeldung", planCode: "start", branchCode: "friseur", isDemo: true });
    const flags = await serviceDb().from("businesses").select("id, is_demo").in("id", [(prod as { businessId: string }).businessId, (inDemo as { businessId: string }).businessId]);
    expect(Object.fromEntries(flags.data!.map((b) => [b.id, b.is_demo]))).toEqual({ [(prod as { businessId: string }).businessId]: false, [(inDemo as { businessId: string }).businessId]: true });
    await serviceDb().from("businesses").delete().in("id", flags.data!.map((b) => b.id));
    await serviceDb().auth.admin.deleteUser(user.user!.id);
  });

  it("Inhaber·innen können das Kennzeichen nicht setzen", async () => {
    const { userDb } = await import("../support/db");
    const owner = await userDb(real.ownerEmail);
    await owner.from("businesses").update({ is_demo: true } as never).eq("id", real.businessId);
    expect((await serviceDb().from("businesses").select("is_demo").eq("id", real.businessId).single()).data!.is_demo).toBe(false);
  });
});

describe("Bereich je Instanz", () => {
  it("Echtbetrieb: alles außer Demo; Demo: nur Demo; Tests: unbegrenzt", async () => {
    const p = (await loadBusinessScope(serviceDb() as never, production))!;
    const d = (await loadBusinessScope(serviceDb() as never, demo))!;
    expect(p.kind).toBe("production");
    expect(d.kind).toBe("demo");
    expect(p.demoIds).toEqual(expect.arrayContaining([...DEMO_IDS, fake.businessId]));
    expect([inScope(p, real.businessId), inScope(p, fake.businessId), inScope(p, DEMO_BUSINESS_ID)]).toEqual([true, false, false]);
    expect([inScope(d, real.businessId), inScope(d, fake.businessId), inScope(d, DEMO_BUSINESS_ID)]).toEqual([false, true, true]);
    expect(await loadBusinessScope(serviceDb() as never, testConfig())).toBeNull();
  });
});

describe("Planer: Echtbetrieb überspringt Demo-Betriebe, Demo bearbeitet nur sie", () => {
  /** Je Betrieb: eine fällige Terminerinnerung und eine abgelaufene Anzahlung. */
  let round = 0;
  async function due(fx: BusinessFixture) {
    const db = serviceDb();
    round += 1;
    const { data: conv } = await db.from("conversations").insert({ business_id: fx.businessId, contact_id: fx.contactId, channel: "web" }).select("id").single().throwOnError();
    // je Durchgang eigene Zeiten – dieselbe Ressource darf nicht doppelt belegt werden
    const startsAt = new Date(Date.now() + (12 + round) * HOUR);
    const { data: b } = await db
      .from("bookings")
      .insert({
        business_id: fx.businessId, resource_id: fx.resourceId, contact_id: fx.contactId, service_id: fx.serviceId, conversation_id: conv!.id,
        starts_at: startsAt.toISOString(), ends_at: new Date(startsAt.getTime() + 30 * 60_000).toISOString(),
        idempotency_key: `iso:${randomUUID()}`, created_by: "staff", created_at: new Date(Date.now() - 5 * 24 * HOUR).toISOString(),
      })
      .select("id")
      .single()
      .throwOnError();
    const { data: b2 } = await db
      .from("bookings")
      .insert({
        business_id: fx.businessId, resource_id: fx.resourceId, contact_id: fx.contactId, service_id: fx.serviceId,
        starts_at: new Date(startsAt.getTime() + 40 * HOUR).toISOString(), ends_at: new Date(startsAt.getTime() + 40.5 * HOUR).toISOString(),
        idempotency_key: `iso:${randomUUID()}`, created_by: "staff",
      })
      .select("id")
      .single()
      .throwOnError();
    await db.from("booking_deposits").insert({ business_id: fx.businessId, booking_id: b2!.id, amount_cents: 1000, stripe_account_id: "acct_1Isolation0001", expires_at: new Date(Date.now() - HOUR).toISOString() }).throwOnError();
    return { conversationId: conv!.id, reminderBooking: b!.id, depositBooking: b2!.id };
  }
  const reminded = async (bookingId: string) => (await serviceDb().from("bookings").select("reminder_status").eq("id", bookingId).single()).data!.reminder_status;
  const deposit = async (bookingId: string) => (await serviceDb().from("booking_deposits").select("status").eq("booking_id", bookingId).single()).data!.status;
  const jobs = SCHEDULER_JOBS.filter((j) => ["booking-reminders", "deposits"].includes(j.name));

  it("Echtbetrieb", async () => {
    const r = await due(real);
    const f = await due(fake);
    await runSchedulerTick(serviceDb() as never, new Date(), production as never, jobs);
    expect(await reminded(r.reminderBooking)).toBe("sent");
    expect(await deposit(r.depositBooking)).toBe("expired");
    expect(await reminded(f.reminderBooking)).toBeNull();
    expect(await deposit(f.depositBooking)).toBe("open");
    expect((await messagesOf(f.conversationId)).filter((m) => m.role === "assistant")).toHaveLength(0);
  });

  it("Demo", async () => {
    const r = await due(real);
    const f = await due(fake);
    await runSchedulerTick(serviceDb() as never, new Date(), demo as never, jobs);
    expect(await reminded(f.reminderBooking)).toBe("sent");
    expect(await deposit(f.depositBooking)).toBe("expired");
    expect(await reminded(r.reminderBooking)).toBeNull();
    expect(await deposit(r.depositBooking)).toBe("open");
  });

  it("ist der Bereich nicht bestimmbar, läuft gar kein Job", async () => {
    const broken = { from: () => ({ select: () => ({ eq: () => ({ limit: async () => ({ data: null, error: { message: "weg" } }) }) }) }) };
    const results = await runSchedulerTick(broken as never, new Date(), production as never, jobs);
    expect(results.every((r) => !r.ok)).toBe(true);
  });
});

describe("Anmeldung je Instanz", () => {
  it("Regeln", () => {
    expect(loginProblem(production, DEMO_OWNER_EMAIL, { demo: 6, real: 0 })).toBe(LOGIN_DEMO_ACCOUNT_IN_PRODUCTION);
    expect(loginProblem(production, "team@studio-sued.test", { demo: 0, real: 0 })).toBe(LOGIN_DEMO_ACCOUNT_IN_PRODUCTION);
    expect(loginProblem(production, "jemand@friseur.example", { demo: 1, real: 0 })).toBe(LOGIN_DEMO_ACCOUNT_IN_PRODUCTION);
    expect(loginProblem(production, "jemand@friseur.example", { demo: 1, real: 1 })).toBeNull();
    expect(loginProblem(production, "neu@friseur.example", { demo: 0, real: 0 })).toBeNull();
    expect(loginProblem(demo, DEMO_OWNER_EMAIL, { demo: 6, real: 0 })).toBeNull();
    expect(loginProblem(demo, "jemand@friseur.example", { demo: 0, real: 2 })).toBe(LOGIN_REAL_ACCOUNT_IN_DEMO);
    expect(loginProblem(demo, "neu@friseur.example", { demo: 0, real: 0 })).toBeNull();
    expect([visibleOnInstance(production, true), visibleOnInstance(production, false), visibleOnInstance(demo, true), visibleOnInstance(demo, false)]).toEqual([false, true, true, false]);
  });

  it("Zugehörigkeit aus der Datenbank: Demo-Inhaber·in nur Demo, Fixture-Inhaber·in nur echt", async () => {
    const { data: demoOwner } = await serviceDb().from("staff_memberships").select("user_id").eq("business_id", DEMO_BUSINESS_ID).eq("role", "owner").single();
    const demoKinds = await membershipKinds(serviceDb() as never, demoOwner!.user_id);
    expect(demoKinds.real).toBe(0);
    expect(demoKinds.demo).toBeGreaterThanOrEqual(2);
    expect(await membershipKinds(serviceDb() as never, real.ownerId)).toEqual({ demo: 0, real: 1 });
  });
});

describe("Reset der Demo", () => {
  it("ändert nur Demo-Betriebe und Demo-Konten – ein echter Betrieb bleibt Zeile für Zeile gleich", async () => {
    const db = serviceDb();
    // ein echtes Abrechnungskonto mit demselben Namen wie das der Demo-Kette (anderer Inhaber)
    const { data: lookalike } = await db.from("billing_accounts").insert({ name: "Demo-Kette (fiktiv)", owner_user_id: real.ownerId }).select("id").single().throwOnError();
    const snapshot = async () => {
      const tables = ["contacts", "conversations", "messages", "bookings", "knowledge_items", "services", "resources", "staff_memberships", "audit_events"] as const;
      const out: Record<string, unknown> = {};
      for (const t of tables) out[t] = (await db.from(t).select("*").eq("business_id", real.businessId).order("created_at" as never)).data;
      out.business = (await db.from("businesses").select("*").eq("id", real.businessId).single()).data;
      out.owner = (await db.auth.admin.getUserById(real.ownerId)).data.user?.email;
      return out;
    };
    const before = await snapshot();
    await applyDemoSeed(db as never, { now: new Date(), staffPassword: PASSWORD });
    expect(await snapshot()).toEqual(before);
    expect((await db.from("billing_accounts").select("id").eq("id", lookalike!.id)).data).toHaveLength(1);
    await db.from("billing_accounts").delete().eq("id", lookalike!.id);
    // Demo-Betriebe sind danach wieder gekennzeichnet
    expect(((await db.from("businesses").select("is_demo").in("id", DEMO_IDS)).data ?? []).every((b) => b.is_demo)).toBe(true);
  }, 60_000);
});
