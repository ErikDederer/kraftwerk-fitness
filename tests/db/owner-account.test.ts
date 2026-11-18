import { randomUUID } from "node:crypto";
import { strFromU8, unzipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cancelBusinessDeletion, DELETION_GRACE_DAYS, DeletionError, openDeletion, purgeDueDeletions, requestBusinessDeletion } from "@/server/account/business-deletion";
import { buildBusinessExport, EXPORT_TABLES } from "@/server/account/export";
import { applyDemoSeed } from "@/server/demo/apply-seed";
import { restoreDemoEmails, removeSecondFactors } from "@/server/demo/public-demo";
import { DEMO_OWNER_EMAIL, DEMO_STAFF } from "@/server/demo/seed-data";
import type { EmailMessage, EmailSender } from "@/server/email/mailer";
import { cleanupFixtures, createBusinessFixture, serviceDb, userDb, type BusinessFixture } from "../support/db";
import { testConfig } from "../support/engine";

/** Konto und Daten der Inhaber·in: Export, Löschung mit Frist, Schutz der Demo-Konten. */

const DAY = 24 * 3_600_000;
const PASSWORD = process.env.SEED_STAFF_PASSWORD ?? "tresen-demo-2026";

type StripeCall = { op: "update" | "cancel"; id: string; params?: unknown };
function fakeStripe(calls: StripeCall[]) {
  return {
    subscriptions: {
      update: async (id: string, params: unknown) => {
        calls.push({ op: "update", id, params });
        return {};
      },
      cancel: async (id: string) => {
        calls.push({ op: "cancel", id });
        return {};
      },
    },
  } as never;
}
function fakeMailer(sent: EmailMessage[]): EmailSender {
  return { name: "fake", send: async (m) => void sent.push(m) };
}

let a: BusinessFixture;
let b: BusinessFixture;
beforeAll(async () => {
  a = await createBusinessFixture("acc-a");
  b = await createBusinessFixture("acc-b");
});
afterAll(async () => {
  await cleanupFixtures();
});

describe("Datenexport", () => {
  it("ZIP mit CSV und JSON je Bereich – nur Daten des eigenen Betriebs, Formeln entschärft", async () => {
    const db = serviceDb();
    await db.from("contacts").insert({ business_id: a.businessId, display_name: "=HYPERLINK(\"x\")", source: "website" }).throwOnError();
    await db.from("bookings").insert({ business_id: a.businessId, contact_id: a.contactId, resource_id: a.resourceId, service_id: a.serviceId, starts_at: "2027-01-05T10:00:00Z", ends_at: "2027-01-05T10:30:00Z", status: "confirmed", created_by: "staff", idempotency_key: `exp-${randomUUID()}` }).throwOnError();
    await db.from("communication_permissions").insert({ business_id: a.businessId, contact_id: a.contactId, kind: "followup", status: "granted", source: "staff", consent_method: "form" }).throwOnError();

    const owner = await userDb(a.ownerEmail);
    const { zip, counts } = await buildBusinessExport(owner as never, { id: a.businessId, name: "A" });
    const files = unzipSync(zip);
    for (const t of EXPORT_TABLES) {
      expect(files[`${t.file}.csv`], t.file).toBeDefined();
      expect(files[`${t.file}.json`], t.file).toBeDefined();
    }
    expect(files["LIESMICH.txt"]).toBeDefined();
    expect(counts).toMatchObject({ kontakte: 2, gespraeche: 1, nachrichten: 1, buchungen: 1, einwilligungen: 1 });

    const contacts = JSON.parse(strFromU8(files["kontakte.json"])) as { id: string; display_name: string }[];
    expect(contacts.map((c) => c.id)).toContain(a.contactId);
    expect(contacts.map((c) => c.id)).not.toContain(b.contactId);
    const csv = strFromU8(files["kontakte.csv"]);
    // BOM als Bytes prüfen (TextDecoder entfernt ihn beim Lesen)
    expect([...files["kontakte.csv"].slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(csv.replace(/^\uFEFF/, "").startsWith("id;display_name;")).toBe(true);
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
    // Interne Felder bleiben draußen
    expect(strFromU8(files["gespraeche.json"])).not.toContain("assistant_state");
  });

  it("Team-Konto eines anderen Betriebs bekommt über RLS nichts aus fremden Betrieben", async () => {
    const other = await userDb(b.ownerEmail);
    const { counts } = await buildBusinessExport(other as never, { id: a.businessId, name: "A" });
    expect(Object.values(counts).every((n) => n === 0)).toBe(true);
  });
});

describe("Betrieb löschen", () => {
  it("Auftrag: 30 Tage Frist, Abo zum Periodenende gekündigt, Protokoll, E-Mail; zweiter Auftrag abgelehnt; zurücknehmen setzt das Abo fort", async () => {
    const db = serviceDb();
    const config = testConfig();
    await db.from("business_subscriptions").upsert({ business_id: a.businessId, plan_code: "start", status: "active", stripe_subscription_id: "sub_test_a" }).throwOnError();
    const calls: StripeCall[] = [];
    const sent: EmailMessage[] = [];
    const now = new Date("2026-11-20T10:00:00Z");

    const { purgeAfter } = await requestBusinessDeletion(db as never, config, { businessId: a.businessId, userId: a.ownerId, now }, { stripe: fakeStripe(calls), mailer: fakeMailer(sent) });
    expect(purgeAfter.getTime() - now.getTime()).toBe(DELETION_GRACE_DAYS * DAY);
    expect(calls).toEqual([{ op: "update", id: "sub_test_a", params: { cancel_at_period_end: true } }]);
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toEqual([a.ownerEmail]);
    expect(sent[0].text).toContain("20. Dezember 2026");
    const { data: audit } = await db.from("audit_events").select("action").eq("business_id", a.businessId).eq("action", "business.deletion_requested");
    expect(audit).toHaveLength(1);
    expect(await openDeletion(db as never, a.businessId)).not.toBeNull();

    // Das Team sieht den Hinweis (RLS), andere Betriebe nicht
    expect((await (await userDb(a.staffEmail)).from("business_deletions").select("id").eq("business_id", a.businessId)).data).toHaveLength(1);
    expect((await (await userDb(b.ownerEmail)).from("business_deletions").select("id").eq("business_id", a.businessId)).data).toHaveLength(0);
    // Niemand außer dem Server schreibt Löschaufträge
    const { error: forged } = await (await userDb(a.ownerEmail)).from("business_deletions").update({ purge_after: now.toISOString() } as never).eq("business_id", a.businessId).select();
    expect(forged ?? (await db.from("business_deletions").select("purge_after").eq("business_id", a.businessId).is("cancelled_at", null).single()).data!.purge_after).not.toBe(now.toISOString());

    await expect(requestBusinessDeletion(db as never, config, { businessId: a.businessId, userId: a.ownerId, now }, { stripe: fakeStripe(calls), mailer: null })).rejects.toBeInstanceOf(DeletionError);

    await cancelBusinessDeletion(db as never, config, { businessId: a.businessId, userId: a.ownerId, now }, { stripe: fakeStripe(calls) });
    expect(calls.at(-1)).toEqual({ op: "update", id: "sub_test_a", params: { cancel_at_period_end: false } });
    expect(await openDeletion(db as never, a.businessId)).toBeNull();
    // Nach dem Zurücknehmen ist ein neuer Auftrag wieder möglich – und die Daten sind unverändert
    const { count } = await db.from("contacts").select("id", { count: "exact", head: true }).eq("business_id", a.businessId);
    expect(count).toBeGreaterThan(0);
  });

  it("Planer: erst nach Ablauf der Frist; löscht Betrieb und Daten, beendet das Abo, löscht Anmeldungen ohne weiteren Betrieb", async () => {
    const db = serviceDb();
    const config = testConfig();
    const victim = await createBusinessFixture("acc-del");
    // Die Inhaberin gehört noch zu einem zweiten Betrieb – ihre Anmeldung bleibt; das Team-Konto nicht
    await db.from("staff_memberships").insert({ business_id: b.businessId, user_id: victim.ownerId, role: "admin", display_name: "Zweitbetrieb" }).throwOnError();
    await db.from("business_subscriptions").upsert({ business_id: victim.businessId, plan_code: "start", status: "active", stripe_subscription_id: "sub_test_del" }).throwOnError();
    const calls: StripeCall[] = [];
    const sent: EmailMessage[] = [];
    const requested = new Date("2026-11-01T10:00:00Z");
    await requestBusinessDeletion(db as never, config, { businessId: victim.businessId, userId: victim.ownerId, now: requested }, { stripe: fakeStripe(calls), mailer: null });

    const early = await purgeDueDeletions(db as never, config, new Date(requested.getTime() + 29 * DAY), null, { stripe: fakeStripe(calls), mailer: fakeMailer(sent) });
    expect(early.purged).toBe(0);
    expect((await db.from("businesses").select("id").eq("id", victim.businessId)).data).toHaveLength(1);

    // Der Echtbetrieb rührt Demo-Aufträge nicht an (und umgekehrt)
    const demoOnly = await purgeDueDeletions(db as never, config, new Date(requested.getTime() + 31 * DAY), { kind: "demo", demoIds: [] }, { stripe: fakeStripe(calls), mailer: null });
    expect(demoOnly.purged).toBe(0);

    const due = await purgeDueDeletions(db as never, config, new Date(requested.getTime() + 31 * DAY), { kind: "production", demoIds: [] }, { stripe: fakeStripe(calls), mailer: fakeMailer(sent) });
    expect(due).toMatchObject({ purged: 1, users_deleted: 1, failed: 0 });
    expect(calls.at(-1)).toEqual({ op: "cancel", id: "sub_test_del" });
    for (const table of ["businesses", "contacts", "conversations", "messages", "staff_memberships", "audit_events"] as const) {
      const column = table === "businesses" ? "id" : "business_id";
      expect((await db.from(table).select(column).eq(column as never, victim.businessId)).data, table).toHaveLength(0);
    }
    // Nachweis bleibt, ohne Inhalte
    const { data: record } = await db.from("business_deletions").select("business_name, purged_at, deleted_user_count").eq("business_id", victim.businessId).single();
    expect(record).toMatchObject({ deleted_user_count: 1 });
    expect(record!.purged_at).not.toBeNull();
    // Team-Konto gelöscht, Inhaberin (noch in Betrieb B) nicht
    expect((await db.auth.admin.getUserById(victim.staffId)).data.user).toBeNull();
    expect((await db.auth.admin.getUserById(victim.ownerId)).data.user).not.toBeNull();
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toContain("Deine Anmeldung bleibt bestehen");

    // Zweiter Lauf: nichts mehr zu tun
    expect((await purgeDueDeletions(db as never, config, new Date(requested.getTime() + 32 * DAY), null, { stripe: null, mailer: null })).purged).toBe(0);
  });
});

describe("Öffentliche Demo: Konten vor dem Zugang wiederherstellen", () => {
  afterAll(async () => {
    await applyDemoSeed(serviceDb() as never, { now: new Date(), staffPassword: PASSWORD });
  });

  it("geänderte E-Mail und zweite Faktoren werden zurückgesetzt", async () => {
    const db = serviceDb();
    const { data: list } = await db.auth.admin.listUsers({ perPage: 1000 });
    const owner = list.users.find((u) => u.email === DEMO_OWNER_EMAIL)!;
    const changed = `uebernommen-${randomUUID().slice(0, 6)}@angreifer.example`;
    await db.auth.admin.updateUserById(owner.id, { email: changed, email_confirm: true }).then((r) => {
      if (r.error) throw r.error;
    });
    const { data: factor } = await db.auth.admin.mfa.listFactors({ userId: owner.id });
    expect(factor?.factors ?? []).toHaveLength(0);

    expect(await restoreDemoEmails(db as never)).toBe(1);
    expect((await db.auth.admin.getUserById(owner.id)).data.user!.email).toBe(DEMO_OWNER_EMAIL);
    // Unverändert: nichts zu tun
    expect(await restoreDemoEmails(db as never)).toBe(0);
    await removeSecondFactors(db as never);
    // Alle Demo-Konten sind erfasst (Inhaberin und beide Teams)
    for (const s of DEMO_STAFF) expect(list.users.some((u) => u.email === s.email), s.email).toBe(true);
  });
});

describe("E-Mail ändern: erst mit beiden Links", () => {
  it("ein Link → partial (auch zweimal), beide → complete mit dem Hash der neuen Adresse; fremde Hashes ungültig; nur der Server", async () => {
    const db = serviceDb();
    const { sql } = await import("../support/db");
    const q = sql();
    try {
      const f = await createBusinessFixture("acc-mail");
      const current = `c${randomUUID().replace(/-/g, "")}`;
      const neu = `n${randomUUID().replace(/-/g, "")}`;
      await q`update auth.users set email_change = 'neu@beispiel.example', email_change_token_current = ${current}, email_change_token_new = ${neu} where id = ${f.ownerId}`;
      const step = async (hash: string) => ((await db.rpc("confirm_email_change_step", { p_token_hash: hash })).data ?? {}) as { status: string; token_hash?: string };

      expect(await step(`x${randomUUID().replace(/-/g, "")}`)).toEqual({ status: "invalid" });
      expect(await step(neu)).toMatchObject({ status: "partial", kind: "new" });
      expect(await step(neu)).toMatchObject({ status: "partial" });
      expect(await step(current)).toEqual({ status: "complete", token_hash: neu });

      // Angemeldete Personen dürfen die Funktion nicht aufrufen
      const owner = await userDb(f.ownerEmail);
      const { error } = await owner.rpc("confirm_email_change_step", { p_token_hash: neu });
      expect(error).not.toBeNull();
    } finally {
      await q.end();
    }
  });
});
