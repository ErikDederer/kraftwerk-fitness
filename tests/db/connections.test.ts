import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ConnectorError } from "@/server/connectors/http";
import { getConnectorOverview, registerBusinessConnector, serverConnectorViews } from "@/server/connectors/registry";
import { disconnectConnection, getConnection, markConnectionError, markConnectionSynced, readConnectionSecret, saveConnection, updateConnectionSecret } from "@/server/connectors/store";
import { anonDb, cleanupFixtures, createBusinessFixture, serviceDb, userDb, type BusinessFixture } from "../support/db";
import { testConfig } from "../support/engine";

/** Aufgabe 40: Konnektor-Rahmen – Speicher, Verschlüsselung, Status und Rechte. */

let a: BusinessFixture;
let b: BusinessFixture;
const key = { encryptionKey: randomBytes(32).toString("base64") };
const db = () => serviceDb() as never;

beforeAll(async () => {
  a = await createBusinessFixture("conn-a");
  b = await createBusinessFixture("conn-b");
});
afterAll(cleanupFixtures);

describe("Speicher", () => {
  it("Zugangsdaten liegen nur verschlüsselt in der Datenbank und lassen sich nur mit dem Schlüssel lesen", async () => {
    const secret = { access_token: "tok-geheim-123", refresh_token: "ref-geheim-456" };
    expect(await saveConnection(db(), key, { businessId: a.businessId, provider: "test_calendar", secret, accountLabel: "praxis@example.test", config: { calendar_id: "primary" } })).toEqual({ ok: true });
    const { data: raw } = await serviceDb().from("connections").select("secret_ciphertext").eq("business_id", a.businessId).eq("provider", "test_calendar").single();
    expect(raw!.secret_ciphertext).toMatch(/^v1:/);
    expect(raw!.secret_ciphertext).not.toContain("geheim");
    expect(await readConnectionSecret(db(), key, a.businessId, "test_calendar")).toEqual(secret);
    // falscher Schlüssel, fremder Betrieb, kein Schlüssel → nichts
    expect(await readConnectionSecret(db(), { encryptionKey: randomBytes(32).toString("base64") }, a.businessId, "test_calendar")).toBeNull();
    expect(await readConnectionSecret(db(), key, b.businessId, "test_calendar")).toBeNull();
    expect(await readConnectionSecret(db(), {}, a.businessId, "test_calendar")).toBeNull();
  });

  it("ohne APP_ENCRYPTION_KEY wird nichts gespeichert – mit verständlicher Meldung", async () => {
    const r = await saveConnection(db(), {}, { businessId: a.businessId, provider: "ohne_schluessel", secret: { t: "x" } });
    expect(r.ok).toBe(false);
    expect(await getConnection(db(), a.businessId, "ohne_schluessel")).toBeNull();
  });

  it("Status: abgeglichen → Fehler mit einem Satz → wieder abgeglichen; Erneuerung der Tokens ändert den Status nicht", async () => {
    await markConnectionSynced(db(), a.businessId, "test_calendar", new Date("2026-11-11T09:00:00Z"));
    expect(await getConnection(db(), a.businessId, "test_calendar")).toMatchObject({ status: "connected", lastSyncAt: "2026-11-11T09:00:00+00:00", lastError: null, accountLabel: "praxis@example.test" });

    await markConnectionError(db(), a.businessId, "test_calendar", new ConnectorError("auth", "test_calendar", 401));
    const failed = await getConnection(db(), a.businessId, "test_calendar");
    expect(failed).toMatchObject({ status: "error", lastError: "Zugang abgelaufen oder widerrufen. Bitte neu verbinden." });

    await updateConnectionSecret(db(), key, a.businessId, "test_calendar", { access_token: "neu" });
    expect((await getConnection(db(), a.businessId, "test_calendar"))!.status).toBe("error");
    expect(await readConnectionSecret(db(), key, a.businessId, "test_calendar")).toEqual({ access_token: "neu" });

    await markConnectionSynced(db(), a.businessId, "test_calendar");
    expect(await getConnection(db(), a.businessId, "test_calendar")).toMatchObject({ status: "connected", lastError: null });
  });

  it("Trennen löscht die Zugangsdaten sofort; spätere Abgleiche beleben die Verbindung nicht wieder; Audit-Einträge", async () => {
    expect(await disconnectConnection(db(), a.businessId, "test_calendar")).toBe(true);
    const { data: raw } = await serviceDb().from("connections").select("status, secret_ciphertext").eq("business_id", a.businessId).eq("provider", "test_calendar").single();
    expect(raw).toEqual({ status: "disconnected", secret_ciphertext: null });
    expect(await readConnectionSecret(db(), key, a.businessId, "test_calendar")).toBeNull();
    await markConnectionSynced(db(), a.businessId, "test_calendar");
    await markConnectionError(db(), a.businessId, "test_calendar", new Error("x"));
    expect((await getConnection(db(), a.businessId, "test_calendar"))!.status).toBe("disconnected");
    expect(await disconnectConnection(db(), b.businessId, "test_calendar")).toBe(false);

    const { data: audit } = await serviceDb().from("audit_events").select("action, details").eq("business_id", a.businessId).like("action", "connection.%").order("created_at");
    expect(audit!.map((e) => e.action)).toEqual(["connection.connected", "connection.disconnected"]);
    expect(JSON.stringify(audit)).not.toContain("geheim");
  });
});

describe("Rechte", () => {
  beforeAll(async () => {
    await saveConnection(db(), key, { businessId: a.businessId, provider: "rls_probe", secret: { token: "nur-server" }, accountLabel: "Konto A" });
    await saveConnection(db(), key, { businessId: b.businessId, provider: "rls_probe", secret: { token: "nur-server" }, accountLabel: "Konto B" });
  });

  it("Inhaber·in sieht den Status des eigenen Betriebs, aber nie die Zugangsdaten", async () => {
    const owner = await userDb(a.ownerEmail);
    const { data } = await owner.from("connections").select("provider, status, account_label, business_id").eq("provider", "rls_probe");
    expect(data).toEqual([{ provider: "rls_probe", status: "connected", account_label: "Konto A", business_id: a.businessId }]);
    const secret = await owner.from("connections").select("secret_ciphertext");
    expect(secret.error).not.toBeNull();
    expect((await owner.from("connections").select("*")).error).not.toBeNull();
  });

  it("Team-Rolle und anonym sehen nichts; niemand schreibt über die API", async () => {
    const staff = await userDb(a.staffEmail);
    expect((await staff.from("connections").select("provider")).data ?? []).toHaveLength(0);
    expect((await anonDb().from("connections").select("provider")).data ?? []).toHaveLength(0);
    const owner = await userDb(a.ownerEmail);
    expect((await owner.from("connections").insert({ business_id: a.businessId, provider: "eigen" })).error).not.toBeNull();
    await owner.from("connections").update({ status: "disconnected" }).eq("business_id", a.businessId);
    await owner.from("connections").delete().eq("business_id", a.businessId);
    expect((await getConnection(db(), a.businessId, "rls_probe"))!.status).toBe("connected");
  });
});

describe("Übersicht „Verbindungen“", () => {
  it("Dienste von Tresen: Zustand aus der Konfiguration, verständlich formuliert, ohne Werte", () => {
    const demo = serverConnectorViews(testConfig());
    expect(demo.map((v) => [v.key, v.state])).toEqual([["model", "not_connected"], ["stripe", "not_connected"], ["email", "not_connected"]]);
    expect(demo[0].detail).toMatch(/Demo/);

    const live = serverConnectorViews({
      ...testConfig(),
      mode: "connected",
      isDemo: false,
      assistant: { ...testConfig().assistant, provider: "anthropic", anthropicApiKey: "sk-test-nicht-echt", anthropicModel: "claude-haiku-5-5" },
      stripe: { secretKey: "rk_test_nicht_echt", webhookSecret: "whsec_nicht_echt", automaticTax: false },
    });
    expect(live.map((v) => [v.key, v.state])).toEqual([["model", "connected"], ["stripe", "connected"], ["email", "not_connected"]]);
    expect(live[0].detail).toContain("claude-haiku-5-5");
    expect(JSON.stringify(live)).not.toMatch(/sk-test|rk_test|whsec/);

    const missing = serverConnectorViews({ ...testConfig(), mode: "connected", isDemo: false });
    expect(missing[0].detail).toMatch(/schalten das Sprachmodell für dich frei/);
    expect(missing[1].detail).toMatch(/wird gerade für dich eingerichtet/);
  });

  it("Anbindungen je Betrieb: nicht verbunden → verbunden → Fehler; fehlende Server-Voraussetzung als ein Satz; nach Branche gefiltert", async () => {
    registerBusinessConnector({ key: "probe_ready", name: "Probe bereit", category: "kalender", summary: "Belegte Zeiten aus deinem Kalender blockieren Vorschläge.", ready: () => true });
    registerBusinessConnector({ key: "probe_missing", name: "Probe fehlt", category: "software", summary: "Termine aus deiner Software.", ready: () => false });
    registerBusinessConnector({ key: "probe_hotel", name: "Nur Hotel", category: "software", summary: "Zimmer abgleichen.", ready: () => true, branches: ["hotel"] });
    const view = async (branch = "friseur") => (await getConnectorOverview(db(), testConfig(), a.businessId, branch)).filter((v) => v.key.startsWith("probe_"));

    expect((await view()).map((v) => [v.key, v.state, v.manageable])).toEqual([
      ["probe_ready", "not_connected", true],
      ["probe_missing", "unavailable", false],
    ]);
    // Demo sagt offen, dass hier nichts verbunden wird; im Echtbetrieb: „schalten wir gerade frei“
    expect((await view())[1].detail).toBe("Termine aus deiner Software. In der Demo lässt sich kein Konto verbinden.");
    const live = (await getConnectorOverview(db(), { ...testConfig(), mode: "connected", isDemo: false }, a.businessId, "friseur")).find((v) => v.key === "probe_missing")!;
    expect(live.detail).toBe("Termine aus deiner Software. Diese Verbindung schalten wir gerade frei.");
    expect((await view("hotel")).map((v) => v.key)).toContain("probe_hotel");

    await saveConnection(db(), key, { businessId: a.businessId, provider: "probe_ready", secret: { t: "x" }, accountLabel: "kalender@example.test" });
    await markConnectionSynced(db(), a.businessId, "probe_ready", new Date("2026-11-11T10:00:00Z"));
    expect((await view())[0]).toMatchObject({ state: "connected", accountLabel: "kalender@example.test", lastSyncAt: "2026-11-11T10:00:00+00:00" });

    await markConnectionError(db(), a.businessId, "probe_ready", new ConnectorError("rate_limit", "probe_ready", 429));
    expect((await view())[0]).toMatchObject({ state: "error", detail: "Der Anbieter begrenzt gerade die Anfragen. Wir versuchen es automatisch später erneut." });
  });
});
