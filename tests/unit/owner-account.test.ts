import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { toCsv } from "@/server/account/export";
import { isFreshRecovery, RECOVERY_WINDOW_MS } from "@/server/auth/recovery";
import { clientIpInfo } from "@/server/client-ip";
import { checkHealth } from "@/server/health";
import { SCHEDULER_JOBS } from "@/server/scheduler/tick";
import { testConfig } from "../support/engine";

const now = Date.parse("2026-11-20T10:00:00Z");
const at = (msAgo: number) => Math.floor((now - msAgo) / 1000);

describe("/passwort/neu nur mit der Sitzung aus der E-Mail", () => {
  it("Link (otp) oder PKCE-Link (recovery), höchstens 15 Minuten alt", () => {
    expect(isFreshRecovery([{ method: "otp", timestamp: at(60_000) }], now)).toBe(true);
    expect(isFreshRecovery([{ method: "recovery", timestamp: at(RECOVERY_WINDOW_MS - 1000) }], now)).toBe(true);
    // nach Zwei-Faktor-Code kommt totp dazu – der Link-Eintrag zählt weiter
    expect(isFreshRecovery([{ method: "totp", timestamp: at(10_000) }, { method: "otp", timestamp: at(120_000) }], now)).toBe(true);
  });

  it("nicht: normale Anmeldung, zu alt, aus der Zukunft, kaputte Angaben", () => {
    expect(isFreshRecovery([{ method: "password", timestamp: at(1000) }], now)).toBe(false);
    expect(isFreshRecovery([{ method: "otp", timestamp: at(RECOVERY_WINDOW_MS + 1000) }], now)).toBe(false);
    expect(isFreshRecovery([{ method: "otp", timestamp: at(-10 * 60_000) }], now)).toBe(false);
    expect(isFreshRecovery(undefined, now)).toBe(false);
    expect(isFreshRecovery("otp", now)).toBe(false);
    expect(isFreshRecovery([{ method: "otp" }], now)).toBe(false);
  });
});

describe("CSV für den Export", () => {
  it("Semikolon, BOM, Anführungszeichen; Formeln entschärft; Objekte als JSON", () => {
    const csv = toCsv([{ a: 'x;"y"', b: "=1+1", c: { k: 1 }, d: null }, { a: "-5", b: "@x", c: [1], d: "\nz" }], ["a", "b", "c", "d"]);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    const lines = csv.slice(1).split("\r\n");
    expect(lines[0]).toBe("a;b;c;d");
    expect(lines[1]).toBe('"x;""y""";\'=1+1;"{""k"":1}";');
    expect(lines[2]).toBe(`'-5;'@x;[1];"\nz"`);
  });
});

describe("Client-Adresse in /api/health (nur Demo)", () => {
  const get = (h: Record<string, string>) => (n: string) => h[n] ?? null;

  it("zeigt Kopfzeile, ob erkannt und wie viele Einträge – nie die Adresse", () => {
    const info = clientIpInfo(get({ "x-forwarded-for": "1.2.3.4, 10.0.0.7" }), "x-forwarded-for");
    expect(info).toMatchObject({ header: "x-forwarded-for", recognized: true, forwarded_for_entries: 2 });
    expect(JSON.stringify(info)).not.toMatch(/10\.0\.0\.7|1\.2\.3\.4/);
    expect(clientIpInfo(get({}), "x-real-ip")).toMatchObject({ header: "x-real-ip", recognized: false, forwarded_for_entries: 0 });
  });

  it("Demo: mit client_ip; Echtbetrieb: ohne", async () => {
    const deps = { database: async () => "ok" as const, chatwoot: async () => "not_configured" as const, redis: async () => "not_configured" as const, clientIp: clientIpInfo(get({ "x-forwarded-for": "1.2.3.4" })) };
    expect((await checkHealth({ ...testConfig(), isDemo: true }, deps)).client_ip?.header).toBe("x-forwarded-for");
    expect((await checkHealth({ ...testConfig(), isDemo: false }, deps)).client_ip).toBeUndefined();
  });
});

describe("Konfiguration und Doku", () => {
  it("render.yaml: TRUSTED_PROXY_HEADER im Dashboard (sync: false)", () => {
    expect(readFileSync("render.yaml", "utf8")).toMatch(/- key: TRUSTED_PROXY_HEADER\n\s+sync: false/);
  });

  it("DEMO.md und README nennen kein Passwort, sondern SEED_STAFF_PASSWORD", () => {
    for (const f of ["DEMO.md", "README.md"]) {
      const text = readFileSync(f, "utf8");
      expect(text, f).not.toContain("tresen-demo-2026");
      expect(text, f).toContain("SEED_STAFF_PASSWORD");
    }
  });

  it("E-Mail ändern: Vorlage mit token_hash über die App, lokal eingetragen", () => {
    expect(readFileSync("supabase/templates/email_change.html", "utf8")).toContain("{{ .RedirectTo }}?token_hash={{ .TokenHash }}&amp;type=email_change");
    expect(readFileSync("supabase/config.toml", "utf8")).toMatch(/\[auth\.email\.template\.email_change\][^[]*email_change\.html/);
  });

  it("der Planer führt fällige Löschungen aus", () => {
    expect(SCHEDULER_JOBS.map((j) => j.name)).toContain("business-deletion");
  });
});
