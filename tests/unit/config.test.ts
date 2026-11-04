import { describe, expect, it } from "vitest";
import { parseConfig } from "@/server/config";

const base = {
  APP_MODE: "demo",
  APP_BASE_URL: "http://localhost:3000",
  NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_xxxxxxxxxxxxxxxxxxxx",
  SUPABASE_SECRET_KEY: "sb_secret_xxxxxxxxxxxxxxxxxxxxxxxxxx",
};

describe("parseConfig", () => {
  it("akzeptiert eine vollständige Demo-Konfiguration in Entwicklung", () => {
    const r = parseConfig(base, "development");
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.config.isDemo).toBe(true);
      expect(r.config.assistant.provider).toBe("mock");
    }
  });

  it("WhatsApp-Preise: Standardwerte und Überschreiben per META_PRICE_*", () => {
    const d = parseConfig(base, "development");
    expect(d.ok && d.config.costs.whatsapp).toEqual({ marketingEur: 0.1131, utilityEur: 0.0456, serviceEur: 0.0456, freeServicePerMonth: 1000 });
    const o = parseConfig({ ...base, META_PRICE_MARKETING_EUR: "0.12", META_FREE_SERVICE_CONVERSATIONS: "0" }, "development");
    expect(o.ok && o.config.costs.whatsapp).toMatchObject({ marketingEur: 0.12, freeServicePerMonth: 0 });
    expect(o.ok && o.config.costs.whatsappTemplateEur).toBe(0.12);
  });

  it("schlägt ohne APP_MODE fehl statt still Demo zu aktivieren", () => {
    const r = parseConfig({ ...base, APP_MODE: undefined }, "production");
    expect(r.ok).toBe(false);
  });

  it("schlägt ohne Supabase-Schlüssel fehl", () => {
    const r = parseConfig({ ...base, SUPABASE_SECRET_KEY: undefined }, "development");
    expect(r.ok).toBe(false);
  });

  it("verweigert Demo in Production ohne ausdrückliche Freigabe", () => {
    expect(parseConfig(base, "production").ok).toBe(false);
    expect(parseConfig({ ...base, DEMO_ALLOW_PRODUCTION: "true" }, "production").ok).toBe(true);
  });

  it("erlaubt OpenAI nicht im Demo-Modus", () => {
    const r = parseConfig(
      { ...base, ASSISTANT_PROVIDER: "openai", OPENAI_API_KEY: "sk-test", OPENAI_MODEL: "gpt-4o-mini", OPENAI_PROCESSING_TERMS_CONFIRMED: "true" },
      "development",
    );
    expect(r.ok).toBe(false);
  });

  it("erfordert bestätigtes Modell und geprüfte Verarbeitungsbedingungen", () => {
    const connected = { ...base, APP_MODE: "connected", ASSISTANT_PROVIDER: "openai", OPENAI_API_KEY: "sk-test" };
    expect(parseConfig({ ...connected, OPENAI_MODEL: "gpt-4-mini", OPENAI_PROCESSING_TERMS_CONFIRMED: "true" }, "development").ok).toBe(false);
    expect(parseConfig({ ...connected, OPENAI_MODEL: "gpt-4o-mini" }, "development").ok).toBe(false);
    expect(parseConfig({ ...connected, OPENAI_MODEL: "gpt-4.1-mini", OPENAI_PROCESSING_TERMS_CONFIRMED: "true" }, "development").ok).toBe(true);
  });

  it("gibt in Fehlermeldungen keine Werte preis", () => {
    const r = parseConfig({ ...base, SUPABASE_SECRET_KEY: "short" }, "development");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.problems.join(" ")).not.toContain("short");
  });
});
