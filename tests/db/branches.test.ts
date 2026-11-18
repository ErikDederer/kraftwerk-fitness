import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LANDING_SLUGS } from "@/domain/landing";
import { parseBranchPackage } from "@/domain/branch-schema";
import { BRANCH_PACKAGES } from "../../scripts/branch-packages/catalog";
import { anonDb, cleanupFixtures, createBusinessFixture, serviceDb, sql, userDb, type BusinessFixture, type TestDb } from "../support/db";

/** Branchenpakete: öffentlicher Katalog (nur lesen), Branche je Betrieb, Umbenennung studios → businesses. */

let a: BusinessFixture;
let ownerA: TestDb;

beforeAll(async () => {
  a = await createBusinessFixture("branches");
  ownerA = await userDb(a.ownerEmail);
});

afterAll(async () => {
  await cleanupFixtures();
});

describe("branch_packages", () => {
  it("alle Pakete sind gültig und decken die drei Buchungsmodelle ab", async () => {
    const { data } = await serviceDb().from("branch_packages").select("*");
    expect(data!.length).toBeGreaterThanOrEqual(30);
    const parsed = data!.map(parseBranchPackage);
    expect(parsed.every(Boolean)).toBe(true);
    const models = new Set(parsed.map((p) => p!.booking_model));
    expect(models).toEqual(new Set(["slot", "stay", "lead"]));
    // Medizin/Physiotherapie bewusst nicht (Gesundheitsdaten)
    expect(parsed.some((p) => /physio|arzt|praxis|medizin/i.test(`${p!.code} ${p!.name}`))).toBe(false);
  });

  it("jede geforderte Landingpage hat genau ein Paket mit Inhalt", async () => {
    // Dieselbe Liste steuert Routing, Proxy-Freigabe und Sitemap
    const slugs = LANDING_SLUGS;
    expect(slugs).toHaveLength(14);
    const { data } = await anonDb().from("branch_packages").select("landing_slug, landing").not("landing", "is", null);
    expect(data!.map((d) => d.landing_slug).sort()).toEqual([...slugs].sort());
  });

  it("Beispiel-Chat: die erste Antwort stellt sich in allen 30 Paketen als Tresa (KI) vor – in Datenbank und Katalog gleich", async () => {
    const GREETING = "Hallo, ich bin Tresa, die digitale Assistenz (KI). ";
    const { data } = await serviceDb().from("branch_packages").select("code, landing").order("code");
    expect(data).toHaveLength(30);
    const catalog = new Map(BRANCH_PACKAGES.map((p) => [p.code, p]));
    let withChat = 0;
    for (const row of data!) {
      const chat = (row.landing as { chat?: { from: string; text: string }[] } | null)?.chat ?? [];
      // Gleicher Stand wie in scripts/branch-packages/catalog.ts (sonst überschreibt die nächste Generierung die Migration)
      expect(chat, row.code).toEqual(catalog.get(row.code)?.landing?.chat ?? []);
      if (chat.length === 0) continue;
      withChat++;
      const first = chat.find((m) => m.from === "assistant");
      expect(first?.text.startsWith(GREETING), `${row.code}: ${first?.text}`).toBe(true);
      expect(first!.text.length).toBeLessThanOrEqual(300);
      // Nur die erste Antwort grüßt – keine doppelte Vorstellung, kein „Hallo! Hallo, …“
      expect(chat.filter((m) => m.text.includes("ich bin Tresa"))).toHaveLength(1);
      expect(first!.text.slice(GREETING.length)).not.toMatch(/^Hallo/);
    }
    expect(withChat).toBe(14);
  });

  it("anonym und angemeldet: nur lesen, nie schreiben", async () => {
    const anon = anonDb();
    expect((await anon.from("branch_packages").select("code").eq("code", "hotel")).data).toEqual([{ code: "hotel" }]);
    const ins = await anon.from("branch_packages").insert({ code: "evil", name: "Evil", group_code: "x", group_name: "x", booking_model: "slot", vocabulary: {} });
    expect(ins.error).not.toBeNull();
    const upd = await ownerA.from("branch_packages").update({ name: "Gehackt" }).eq("code", "hotel").select("code");
    expect(upd.error ?? upd.data).toSatisfy((r: unknown) => r !== null && (!Array.isArray(r) || r.length === 0));
    const del = await ownerA.from("branch_packages").delete().eq("code", "hotel").select("code");
    expect(del.error ?? del.data).toSatisfy((r: unknown) => r !== null && (!Array.isArray(r) || r.length === 0));
    expect((await serviceDb().from("branch_packages").select("name").eq("code", "hotel").single()).data?.name).toBe("Hotel");
  });

  it("inaktive Pakete sind nicht öffentlich sichtbar", async () => {
    await serviceDb().from("branch_packages").update({ active: false }).eq("code", "autohandel");
    try {
      expect((await anonDb().from("branch_packages").select("code").eq("code", "autohandel")).data).toEqual([]);
    } finally {
      await serviceDb().from("branch_packages").update({ active: true }).eq("code", "autohandel");
    }
  });
});

describe("businesses.branch_code", () => {
  it("Inhaber·in kann die Branche nicht selbst ändern (nur die Service-Rolle)", async () => {
    const r = await ownerA.from("businesses").update({ branch_code: "hotel" }).eq("id", a.businessId).select("branch_code");
    expect(r.error).not.toBeNull();
    expect((await serviceDb().from("businesses").select("branch_code").eq("id", a.businessId).single()).data?.branch_code).toBe("fitness");
  });

  it("unbekannte Branche verletzt den Fremdschlüssel", async () => {
    const r = await serviceDb().from("businesses").update({ branch_code: "gibtsnicht" }).eq("id", a.businessId);
    expect(r.error?.code).toBe("23503");
  });
});

describe("Umbenennung studios → businesses", () => {
  it("keine Tabelle, Spalte oder Funktion heißt mehr studio*", async () => {
    const db = sql();
    try {
      const cols = await db`select table_name, column_name from information_schema.columns where table_schema = 'public' and (table_name like '%studio%' or column_name like '%studio%')`;
      expect(cols).toEqual([]);
      const fns = await db`select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname in ('public','private') and (p.proname like '%studio%' or p.prosrc ~ '\\mstudio_id\\M' or p.prosrc ~ '\\mstudios\\M')`;
      expect(fns).toEqual([]);
      const pols = await db`select policyname from pg_policies where schemaname = 'public' and policyname like '%studio%'`;
      expect(pols).toEqual([]);
    } finally {
      await db.end();
    }
  });

  it("RPCs ohne abhängige Objekte behalten ihre Ausführungsrechte (nur Service-Rolle)", async () => {
    const db = sql();
    try {
      const rows = await db`select proacl::text as acl from pg_proc where proname = 'apply_retention'`;
      expect(rows[0].acl).toContain("service_role=X");
      expect(rows[0].acl).not.toContain("authenticated=X");
      expect(rows[0].acl).not.toMatch(/(^|[{,])=X/);
    } finally {
      await db.end();
    }
  });
});
