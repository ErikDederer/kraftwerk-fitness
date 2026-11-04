import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  anonDb,
  cleanupFixtures,
  createStudioFixture,
  serviceDb,
  sql,
  userDb,
  type StudioFixture,
  type TestDb,
} from "../support/db";

/**
 * RLS-Isolationstests mit echten Nutzersitzungen (Rolle authenticated) bzw. anonym.
 * Die Service-Rolle wird nur zum Anlegen der Fixtures verwendet.
 */

const TABLES = [
  "studios", "staff_memberships", "contacts", "conversations", "messages", "trainers", "services",
  "trainer_availability", "appointments", "membership_flows", "communication_permissions",
  "scheduled_followups", "knowledge_items", "audit_events", "inbound_events", "usage_events",
] as const;

let a: StudioFixture;
let b: StudioFixture;
let staffA: TestDb;
let ownerA: TestDb;

beforeAll(async () => {
  a = await createStudioFixture("a");
  b = await createStudioFixture("b");
  staffA = await userDb(a.staffEmail);
  ownerA = await userDb(a.ownerEmail);
});

afterAll(async () => {
  await cleanupFixtures();
});

describe("Schema-Grundlagen", () => {
  it("hat RLS auf allen Tabellen im public-Schema aktiviert", async () => {
    const db = sql();
    try {
      const rows = await db<{ relname: string; relrowsecurity: boolean }[]>`
        select c.relname, c.relrowsecurity
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r'`;
      expect(rows.length).toBeGreaterThanOrEqual(TABLES.length);
      for (const r of rows) expect(r.relrowsecurity, r.relname).toBe(true);
    } finally {
      await db.end();
    }
  });

  it("hat keine bedingungslos erlaubenden Policies (using true)", async () => {
    const db = sql();
    try {
      const rows = await db<{ policyname: string }[]>`
        select policyname from pg_policies
        where schemaname = 'public' and (qual = 'true' or with_check = 'true')`;
      expect(rows).toEqual([]);
    } finally {
      await db.end();
    }
  });
});

describe("Anonymer Zugriff", () => {
  it.each(TABLES)("liest keine Zeilen aus %s", async (table) => {
    const { data, error } = await anonDb().from(table).select("*").limit(5);
    // Entweder Rechtefehler oder leere Ergebnismenge – niemals Daten
    expect(error !== null || (data ?? []).length === 0).toBe(true);
    expect(data ?? []).toHaveLength(0);
  });

  it("Selbstregistrierung gibt keinen Zugriff auf Studios (erst eigenes Studio anlegen)", async () => {
    const db = anonDb();
    const email = `neu-${randomUUID().slice(0, 8)}@test.invalid`;
    const { data, error } = await db.auth.signUp({ email, password: "irgendwas-langes-123" });
    expect(error).toBeNull();
    try {
      for (const t of ["studios", "staff_memberships", "contacts", "conversations", "messages", "studio_subscriptions"] as const) {
        const { data: rows } = await db.from(t).select("*").limit(5);
        expect(rows ?? [], t).toHaveLength(0);
      }
      // Kein Studio direkt anlegbar und keine Selbst-Zuordnung als Inhaber·in
      expect((await db.from("studios").insert({ name: "Hack" })).error).not.toBeNull();
      expect((await db.from("staff_memberships").insert({ studio_id: a.studioId, user_id: data.user!.id, role: "owner", display_name: "x" })).error).not.toBeNull();
    } finally {
      if (data.user) await serviceDb().auth.admin.deleteUser(data.user.id);
    }
  });

  it("kann keine Kontakte anlegen", async () => {
    const { error } = await anonDb()
      .from("contacts")
      .insert({ studio_id: a.studioId, display_name: "X", source: "website" });
    expect(error).not.toBeNull();
  });
});

describe("Studio-Isolation", () => {
  it("Team-Konto sieht eigene Kontakte, aber keine fremden", async () => {
    const { data } = await staffA.from("contacts").select("id, studio_id");
    const ids = (data ?? []).map((r) => r.id);
    expect(ids).toContain(a.contactId);
    expect(ids).not.toContain(b.contactId);
    expect((data ?? []).every((r) => r.studio_id === a.studioId)).toBe(true);
  });

  it("direkter Zugriff auf fremde IDs liefert nichts (kein IDOR)", async () => {
    const contact = await staffA.from("contacts").select("*").eq("id", b.contactId).maybeSingle();
    expect(contact.data).toBeNull();
    const msgs = await staffA.from("messages").select("*").eq("conversation_id", b.conversationId);
    expect(msgs.data ?? []).toHaveLength(0);
    const studio = await staffA.from("studios").select("*").eq("id", b.studioId).maybeSingle();
    expect(studio.data).toBeNull();
  });

  it.each(TABLES)("liefert in %s nur Zeilen des eigenen Studios", async (table) => {
    const { data } = await ownerA.from(table).select("*").limit(1000);
    for (const row of (data ?? []) as Record<string, unknown>[]) {
      const studioId = table === "studios" ? row.id : row.studio_id;
      expect(studioId).toBe(a.studioId);
    }
  });

  it("fremdes Studio kann eigene Kontakte nicht ändern", async () => {
    const { data } = await staffA
      .from("contacts")
      .update({ notes: "manipuliert" })
      .eq("id", b.contactId)
      .select("id");
    expect(data ?? []).toHaveLength(0);
    const check = await serviceDb().from("contacts").select("notes").eq("id", b.contactId).single();
    expect(check.data?.notes).not.toBe("manipuliert");
  });
});

describe("Rollen und Rechteausweitung", () => {
  it("Nutzer kann sich nicht selbst einem Studio hinzufügen", async () => {
    const { error } = await staffA
      .from("staff_memberships")
      .insert({ studio_id: b.studioId, user_id: a.staffId, role: "owner", display_name: "Eindringling" });
    expect(error).not.toBeNull();
    const check = await serviceDb().from("staff_memberships").select("id").eq("studio_id", b.studioId).eq("user_id", a.staffId);
    expect(check.data ?? []).toHaveLength(0);
  });

  it("Team-Konto kann die eigene Rolle nicht erhöhen", async () => {
    const { error } = await staffA.from("staff_memberships").update({ role: "owner" }).eq("user_id", a.staffId);
    expect(error).not.toBeNull();
    const check = await serviceDb().from("staff_memberships").select("role").eq("user_id", a.staffId).single();
    expect(check.data?.role).toBe("staff");
  });

  it("auch Inhaber·in kann Mitgliedschaften nicht direkt ändern", async () => {
    const { error } = await ownerA.from("staff_memberships").update({ role: "admin" }).eq("user_id", a.staffId);
    expect(error).not.toBeNull();
  });

  it("studio_id eines Kontakts kann nicht geändert werden", async () => {
    const { error } = await ownerA.from("contacts").update({ studio_id: b.studioId }).eq("id", a.contactId);
    expect(error).not.toBeNull();
    const check = await serviceDb().from("contacts").select("studio_id").eq("id", a.contactId).single();
    expect(check.data?.studio_id).toBe(a.studioId);
  });

  it("selbst gesetzte user_metadata verleiht keine Rechte", async () => {
    const { error } = await staffA.auth.updateUser({ data: { role: "owner", studio_id: b.studioId } });
    expect(error).toBeNull();
    const fresh = await userDb(a.staffEmail);
    const { data } = await fresh.from("contacts").select("id").eq("id", b.contactId);
    expect(data ?? []).toHaveLength(0);
    const knowledge = await fresh.from("knowledge_items").update({ content: "x" }).eq("studio_id", a.studioId).select("id");
    expect(knowledge.data ?? []).toHaveLength(0);
  });

  it("Team-Rolle darf Wissen und Einstellungen nicht ändern", async () => {
    const k = await staffA.from("knowledge_items").update({ content: "geändert" }).eq("studio_id", a.studioId).select("id");
    expect(k.data ?? []).toHaveLength(0);
    const s = await staffA.from("studios").update({ assistant_enabled: false }).eq("id", a.studioId).select("id");
    expect(s.data ?? []).toHaveLength(0);
  });

  it("Inhaber·in darf Wissen des eigenen Studios ändern, nicht des fremden", async () => {
    const own = await ownerA.from("knowledge_items").update({ content: "Neu 12 €" }).eq("studio_id", a.studioId).select("id");
    expect(own.data ?? []).toHaveLength(1);
    const foreign = await ownerA.from("knowledge_items").update({ content: "Neu" }).eq("studio_id", b.studioId).select("id");
    expect(foreign.data ?? []).toHaveLength(0);
  });

  it("Massenversand lässt sich nicht aktivieren", async () => {
    const { error } = await serviceDb().from("studios").update({ marketing_broadcasts_enabled: true }).eq("id", a.studioId);
    expect(error).not.toBeNull();
  });

  it("Team-Rolle sieht kein Audit-Log, Inhaber·in schon", async () => {
    const staff = await staffA.from("audit_events").select("id");
    expect(staff.data ?? []).toHaveLength(0);
    const owner = await ownerA.from("audit_events").select("id");
    expect((owner.data ?? []).length).toBeGreaterThan(0);
  });

  it("Nachrichten können nicht direkt eingefügt werden (nur über geprüfte Funktionen)", async () => {
    const { error } = await ownerA
      .from("messages")
      .insert({ studio_id: a.studioId, conversation_id: a.conversationId, role: "assistant", body: "gefälscht" });
    expect(error).not.toBeNull();
  });
});
