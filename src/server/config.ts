import "server-only";
import { z } from "zod";
import { DEFAULT_WHATSAPP_PRICES, type WhatsAppPrices } from "@/domain/kpis";

/**
 * Zentrale, serverseitige Konfiguration.
 *
 * Grundsätze:
 * - Kein stiller Fallback: Fehlt etwas, liefert `getConfig()` einen Fehlerzustand,
 *   den Layout und Server Actions als sichere Fehlerseite bzw. Fehler behandeln.
 * - Demo-Modus muss ausdrücklich gesetzt werden und ist in Production zusätzlich
 *   über `DEMO_ALLOW_PRODUCTION=true` freizugeben.
 * - Ein echtes Sprachmodell ist nur im Connected-Modus und nur nach expliziter
 *   Freigabe (Modell bestätigt, Verarbeitungsbedingungen geprüft) erlaubt.
 */

export const ALLOWED_OPENAI_MODELS = ["gpt-4o-mini", "gpt-4.1-mini"] as const;
/** Standard für den Echtbetrieb: Claude Haiku (Anthropic) */
export const ALLOWED_ANTHROPIC_MODELS = ["claude-haiku-5-5"] as const;
export const DEFAULT_ANTHROPIC_MODEL = "claude-haiku-5-5";

const booleanFlag = z
  .enum(["true", "false"])
  .optional()
  .transform((v) => v === "true");

const optionalNumber = z.coerce.number().nonnegative().optional();

const envSchema = z
  .object({
    APP_MODE: z.enum(["demo", "connected"], {
      error: "APP_MODE muss 'demo' oder 'connected' sein",
    }),
    APP_BASE_URL: z.url({ error: "APP_BASE_URL muss eine gültige URL sein" }),
    // Staging = Testumgebung mit echten Anbindungen im Testmodus: nie in Suchmaschinen, nie mit Live-Zahlungsschlüsseln
    APP_STAGE: z.enum(["production", "staging"], { error: "APP_STAGE muss 'production' oder 'staging' sein" }).default("production"),
    NEXT_PUBLIC_SUPABASE_URL: z.url(),
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(20),
    SUPABASE_SECRET_KEY: z.string().min(20),
    DEMO_ALLOW_PRODUCTION: booleanFlag,
    // Öffentliche Demo (Portfolio): Zugang mit einem Klick, stündlicher Reset, riskante Aktionen gesperrt, nie indexiert
    PUBLIC_DEMO: booleanFlag,
    // Passwort der Demo-Konten – nur damit der Reset es wiederherstellen kann (der Ein-Klick-Zugang braucht es nicht)
    SEED_STAFF_PASSWORD: z.string().min(12).max(200).optional(),
    ASSISTANT_PROVIDER: z.enum(["mock", "anthropic", "openai"]).default("mock"),
    ANTHROPIC_API_KEY: z.string().optional(),
    ANTHROPIC_MODEL: z.string().default(DEFAULT_ANTHROPIC_MODEL),
    ANTHROPIC_PROCESSING_TERMS_CONFIRMED: booleanFlag,
    OPENAI_API_KEY: z.string().optional(),
    OPENAI_MODEL: z.string().optional(),
    OPENAI_PROCESSING_TERMS_CONFIRMED: booleanFlag,
    ASSISTANT_MAX_TOOL_CALLS: z.coerce.number().int().min(1).max(10).default(4),
    ASSISTANT_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(15000),
    ASSISTANT_MAX_HISTORY_MESSAGES: z.coerce.number().int().min(2).max(40).default(12),
    ASSISTANT_DAILY_MODEL_CALL_LIMIT: z.coerce.number().int().min(0).default(500),
    COST_MODEL_EUR_PER_1K_TOKENS: optionalNumber,
    // Modellpreise in EUR je 1 Mio. Tokens (aus der Preisliste des Anbieters; ohne Angabe gilt die Pauschale oben)
    ANTHROPIC_PRICE_INPUT_EUR_PER_MTOK: optionalNumber,
    ANTHROPIC_PRICE_OUTPUT_EUR_PER_MTOK: optionalNumber,
    ANTHROPIC_PRICE_CACHE_READ_EUR_PER_MTOK: optionalNumber,
    ANTHROPIC_PRICE_CACHE_WRITE_EUR_PER_MTOK: optionalNumber,
    OPENAI_PRICE_INPUT_EUR_PER_MTOK: optionalNumber,
    OPENAI_PRICE_OUTPUT_EUR_PER_MTOK: optionalNumber,
    OPENAI_PRICE_CACHED_INPUT_EUR_PER_MTOK: optionalNumber,
    // Meta-Preise WhatsApp (Deutschland, je Gespräch/Vorlage) – bei Preisänderungen hier anpassen, nicht im Code
    META_PRICE_MARKETING_EUR: optionalNumber,
    META_PRICE_UTILITY_EUR: optionalNumber,
    META_PRICE_SERVICE_EUR: optionalNumber,
    META_FREE_SERVICE_CONVERSATIONS: z.coerce.number().int().nonnegative().optional(),
    // veraltet: früherer Name für den Marketing-Preis
    COST_WHATSAPP_TEMPLATE_EUR: optionalNumber,
    // Kalender-Anbindungen (OAuth-Clients der Plattform; Betriebe verbinden ihr Konto per Klick)
    GOOGLE_OAUTH_CLIENT_ID: z.string().min(1).optional(),
    GOOGLE_OAUTH_CLIENT_SECRET: z.string().min(1).optional(),
    MICROSOFT_OAUTH_CLIENT_ID: z.string().min(1).optional(),
    MICROSOFT_OAUTH_CLIENT_SECRET: z.string().min(1).optional(),
    MICROSOFT_OAUTH_TENANT: z.string().regex(/^[A-Za-z0-9.-]{1,80}$/).optional(),
    // E-Mail an Inhaber·innen (Budgetwarnung, neue Anfrage, Wochenbericht). Ohne SMTP_HOST wird nichts versendet –
    // die App zeigt das unter Einstellungen → Verbindungen an.
    SMTP_HOST: z.string().min(1).optional(),
    SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
    SMTP_USER: z.string().optional(),
    SMTP_PASSWORD: z.string().optional(),
    SMTP_FROM: z.string().optional(),
    SMTP_SECURE: booleanFlag,
    // Geteilter Speicher für Rate-Limits über mehrere Instanzen (optional; ohne: Speicher je Instanz)
    REDIS_URL: z.string().regex(/^rediss?:\/\/\S+$/, { error: "muss mit redis:// oder rediss:// beginnen" }).optional(),
    // Fehlerberichte an Sentry (optional); gesendet werden nur Fehlerart und bereinigte Meldung, nie Inhalte
    SENTRY_DSN: z.string().regex(/^https:\/\/[^@\s]+@[^/\s]+\/\d+$/, { error: "kein gültiger Sentry-DSN" }).optional(),
    // Bot-Schutz bei der Registrierung (Cloudflare Turnstile): Site-Key im Browser, Secret für die Prüfung auf dem Server
    NEXT_PUBLIC_TURNSTILE_SITE_KEY: z.string().regex(/^[0-9a-zA-Z_-]{10,100}$/).optional(),
    TURNSTILE_SECRET_KEY: z.string().regex(/^[0-9a-zA-Z_-]{10,200}$/).optional(),
    CRON_SECRET: z.string().min(32, { error: "mindestens 32 Zeichen" }).optional(),
    APP_ENCRYPTION_KEY: z
      .string()
      .refine((v) => Buffer.from(v, "base64").length === 32, { error: "muss 32 Byte (base64) lang sein" })
      .optional(),
    CHATWOOT_BASE_URL: z.url().optional(),
    CHATWOOT_PUBLIC_URL: z.url().optional(),
    MAGICLINE_API_BASE_URL: z.url().optional(),
    MAGICLINE_API_KEY: z.string().optional(),
    CHATWOOT_PLATFORM_TOKEN: z.string().min(10).optional(),
    // Self-Service-Registrierung (Standard: an)
    SIGNUP_ENABLED: z.enum(["true", "false"]).default("true").transform((v) => v === "true"),
    STRIPE_SECRET_KEY: z.string().regex(/^(sk|rk)_(test|live)_/, { error: "muss mit sk_/rk_ beginnen" }).optional(),
    STRIPE_WEBHOOK_SECRET: z.string().startsWith("whsec_").optional(),
    // Anzahlungen (Stripe Connect): Signatur-Geheimnis des Webhooks für Ereignisse auf verbundenen Konten
    STRIPE_CONNECT_WEBHOOK_SECRET: z.string().startsWith("whsec_").optional(),
    STRIPE_CHAIN_COUPON_ID: z.string().max(100).optional(),
    STRIPE_AUTOMATIC_TAX: booleanFlag,
    META_APP_ID: z.string().regex(/^\d{5,30}$/).optional(),
    // Meta-Webhooks (Lead-Anzeigen): App-Geheimnis prüft die Signatur, Verify-Token bestätigt die Einrichtung
    META_APP_SECRET: z.string().regex(/^[a-f0-9]{32}$/, { error: "32 Zeichen (hexadezimal) aus der Meta-App" }).optional(),
    META_WEBHOOK_VERIFY_TOKEN: z.string().min(16, { error: "mindestens 16 Zeichen" }).max(200).optional(),
    META_GRAPH_VERSION: z.string().regex(/^v\d{2}\.\d$/).default("v24.0"),
    META_EMBEDDED_SIGNUP_CONFIG_ID: z.string().regex(/^\d{5,30}$/).optional(),
  })
  .superRefine((env, ctx) => {
    if (env.ASSISTANT_PROVIDER === "anthropic") {
      if (env.APP_MODE !== "connected") {
        ctx.addIssue({ code: "custom", path: ["ASSISTANT_PROVIDER"], message: "Ein echtes Modell ist im Demo-Modus nicht erlaubt" });
      }
      if (!env.ANTHROPIC_API_KEY) ctx.addIssue({ code: "custom", path: ["ANTHROPIC_API_KEY"], message: "fehlt" });
      if (!(ALLOWED_ANTHROPIC_MODELS as readonly string[]).includes(env.ANTHROPIC_MODEL)) {
        ctx.addIssue({ code: "custom", path: ["ANTHROPIC_MODEL"], message: `erlaubt: ${ALLOWED_ANTHROPIC_MODELS.join(", ")}` });
      }
      if (!env.ANTHROPIC_PROCESSING_TERMS_CONFIRMED) {
        ctx.addIssue({
          code: "custom",
          path: ["ANTHROPIC_PROCESSING_TERMS_CONFIRMED"],
          message: "Verarbeitungsbedingungen (DPA, Aufbewahrung) müssen bestätigt sein",
        });
      }
    }
    for (const p of ["GOOGLE", "MICROSOFT"] as const) {
      const id = env[`${p}_OAUTH_CLIENT_ID`];
      const secret = env[`${p}_OAUTH_CLIENT_SECRET`];
      if (Boolean(id) !== Boolean(secret)) {
        ctx.addIssue({ code: "custom", path: [`${p}_OAUTH_CLIENT_SECRET`], message: `${p}_OAUTH_CLIENT_ID und ${p}_OAUTH_CLIENT_SECRET gehören zusammen` });
      }
      if (id && !env.APP_ENCRYPTION_KEY) {
        ctx.addIssue({ code: "custom", path: ["APP_ENCRYPTION_KEY"], message: "wird für Kalender-Verbindungen benötigt (Zugangsdaten werden verschlüsselt gespeichert)" });
      }
    }
    if (env.APP_STAGE === "staging") {
      if (env.STRIPE_SECRET_KEY && /^(sk|rk)_live_/.test(env.STRIPE_SECRET_KEY)) {
        ctx.addIssue({ code: "custom", path: ["STRIPE_SECRET_KEY"], message: "In der Testumgebung (APP_STAGE=staging) nur Test-Schlüssel (sk_test_/rk_test_)" });
      }
      if (!/(^|[.-])(staging|stage|test|preview|dev|localhost)([.-]|:|$)/.test(new URL(env.APP_BASE_URL).host)) {
        ctx.addIssue({ code: "custom", path: ["APP_BASE_URL"], message: "In der Testumgebung muss die Adresse als Test erkennbar sein (z. B. staging.deine-domain.de)" });
      }
    }
    if (Boolean(env.NEXT_PUBLIC_TURNSTILE_SITE_KEY) !== Boolean(env.TURNSTILE_SECRET_KEY)) {
      ctx.addIssue({ code: "custom", path: ["TURNSTILE_SECRET_KEY"], message: "Turnstile braucht Site-Key und Secret zusammen" });
    }
    if (env.SMTP_HOST) {
      // „Name <adresse@domain>“ oder nur die Adresse
      const address = /<([^<>]+)>\s*$/.exec(env.SMTP_FROM ?? "")?.[1] ?? (env.SMTP_FROM ?? "").trim();
      if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(address)) {
        ctx.addIssue({ code: "custom", path: ["SMTP_FROM"], message: "Absenderadresse fehlt oder ist ungültig (z. B. Tresen AI <hallo@tresen.ai>)" });
      }
      if (Boolean(env.SMTP_USER) !== Boolean(env.SMTP_PASSWORD)) {
        ctx.addIssue({ code: "custom", path: ["SMTP_PASSWORD"], message: "SMTP_USER und SMTP_PASSWORD gehören zusammen" });
      }
    }
    if (env.ASSISTANT_PROVIDER === "openai") {
      if (env.APP_MODE !== "connected") {
        ctx.addIssue({
          code: "custom",
          path: ["ASSISTANT_PROVIDER"],
          message: "Ein echtes Modell ist im Demo-Modus nicht erlaubt",
        });
      }
      if (!env.OPENAI_API_KEY) {
        ctx.addIssue({ code: "custom", path: ["OPENAI_API_KEY"], message: "fehlt" });
      }
      if (
        !env.OPENAI_MODEL ||
        !(ALLOWED_OPENAI_MODELS as readonly string[]).includes(env.OPENAI_MODEL)
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["OPENAI_MODEL"],
          message: `muss bestätigt werden: ${ALLOWED_OPENAI_MODELS.join(" oder ")}`,
        });
      }
      if (!env.OPENAI_PROCESSING_TERMS_CONFIRMED) {
        ctx.addIssue({
          code: "custom",
          path: ["OPENAI_PROCESSING_TERMS_CONFIRMED"],
          message: "Verarbeitungsbedingungen (AVV/DPA, Region, Aufbewahrung) müssen bestätigt sein",
        });
      }
    }
  });

export type AppConfig = {
  mode: "demo" | "connected";
  isDemo: boolean;
  /** Nur Tests: Planer und Versand ohne Begrenzung auf Demo- bzw. echte Betriebe */
  businessScope?: "all";
  /** Öffentlich erreichbare Demo: Ein-Klick-Zugang, automatischer Reset, gesperrte Aktionen */
  publicDemo?: { staffPassword?: string };
  /** Testumgebung (Staging): nicht indexieren, Hinweis in der App, keine Live-Zahlungsschlüssel */
  isStaging: boolean;
  baseUrl: string;
  supabase: { url: string; publishableKey: string; secretKey: string };
  assistant: {
    provider: "mock" | "anthropic" | "openai";
    /** Vollständig freigegebene Anbieter (Schlüssel, erlaubtes Modell, bestätigte Bedingungen, Connected-Modus) – zwischen diesen kann ein Betrieb wählen */
    available?: ("anthropic" | "openai")[];
    anthropicApiKey?: string;
    anthropicModel?: string;
    openaiApiKey?: string;
    openaiModel?: string;
    maxToolCalls: number;
    timeoutMs: number;
    maxHistoryMessages: number;
    dailyModelCallLimit: number;
  };
  /** Geheimnis für den Scheduler-Endpunkt; ohne Wert ist /api/cron/* deaktiviert */
  cronSecret?: string;
  /** Bot-Schutz bei der Registrierung (Cloudflare Turnstile) */
  turnstile?: { siteKey: string; secretKey: string };
  redisUrl?: string;
  sentryDsn?: string;
  /** Schlüssel für gespeicherte Zugangsdaten (AES-256-GCM); ohne Wert keine Kanalanbindung */
  encryptionKey?: string;
  magicline?: { baseUrl?: string; apiKey?: string };
  /** OAuth-Clients für Kalender; fehlt einer, ist die Anbindung „bald verfügbar“ */
  calendar?: { google?: { clientId: string; clientSecret: string }; microsoft?: { clientId: string; clientSecret: string; tenant?: string } };
  /** SMTP-Zugang für E-Mails an Inhaber·innen; fehlt er, wird nichts versendet */
  smtp?: { host: string; port: number; secure: boolean; user?: string; password?: string; from: string };
  signupEnabled?: boolean;
  stripe?: { secretKey?: string; webhookSecret?: string; connectWebhookSecret?: string; chainCouponId?: string; automaticTax: boolean };
  meta?: { appId?: string; embeddedSignupConfigId?: string; appSecret?: string; webhookVerifyToken?: string; graphVersion?: string };
  chatwoot: {
    /** Interne Basis-URL für API-Aufrufe (z. B. http://chatwoot-rails:3000) */
    baseUrl?: string;
    /** Öffentliche URL der Team-Inbox (Links für Menschen) */
    publicUrl?: string;
    /** Platform-App-Token (Kontoanlage beim Onboarding) */
    platformToken?: string;
  };
  costs: {
    /** Preis je Marketing-Vorlage (= whatsapp.marketingEur); wird beim Kampagnenversand gebucht */
    whatsappTemplateEur?: number;
    modelEurPer1kTokens?: number;
    /** Preise je Anbieter in EUR je 1 Mio. Tokens (Ein-/Ausgabe, Cache) */
    model?: Partial<Record<"anthropic" | "openai", import("@/domain/pricing").ModelPrices>>;
    whatsapp?: WhatsAppPrices;
  };
};

/**
 * Anbieter, die vollständig freigegeben sind – unabhängig davon, welcher der Standard ist.
 * Dieselben Bedingungen wie bei der Prüfung des Standards: Connected-Modus, Schlüssel, erlaubtes Modell, bestätigte Bedingungen.
 */
function availableProviders(env: {
  APP_MODE: string;
  ANTHROPIC_API_KEY?: string;
  ANTHROPIC_MODEL: string;
  ANTHROPIC_PROCESSING_TERMS_CONFIRMED?: boolean;
  OPENAI_API_KEY?: string;
  OPENAI_MODEL?: string;
  OPENAI_PROCESSING_TERMS_CONFIRMED?: boolean;
}): ("anthropic" | "openai")[] {
  if (env.APP_MODE !== "connected") return [];
  const out: ("anthropic" | "openai")[] = [];
  if (env.ANTHROPIC_API_KEY && (ALLOWED_ANTHROPIC_MODELS as readonly string[]).includes(env.ANTHROPIC_MODEL) && env.ANTHROPIC_PROCESSING_TERMS_CONFIRMED) out.push("anthropic");
  if (env.OPENAI_API_KEY && env.OPENAI_MODEL && (ALLOWED_OPENAI_MODELS as readonly string[]).includes(env.OPENAI_MODEL) && env.OPENAI_PROCESSING_TERMS_CONFIRMED) out.push("openai");
  return out;
}

export type ConfigResult =
  | { ok: true; config: AppConfig }
  | { ok: false; problems: string[] };

/** Gibt nur Variablennamen und Regeln zurück – niemals Werte. */
export function parseConfig(
  raw: Record<string, string | undefined>,
  nodeEnv: string | undefined = process.env.NODE_ENV,
): ConfigResult {
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      problems: parsed.error.issues.map(
        (i) => `${i.path.join(".") || "Konfiguration"}: ${i.message}`,
      ),
    };
  }
  const env = parsed.data;
  if (env.PUBLIC_DEMO && env.APP_MODE !== "demo") {
    return { ok: false, problems: ["PUBLIC_DEMO=true ist nur zusammen mit APP_MODE=demo erlaubt"] };
  }
  if (env.APP_MODE === "demo" && nodeEnv === "production" && !env.DEMO_ALLOW_PRODUCTION) {
    return {
      ok: false,
      problems: [
        "APP_MODE=demo in Production erfordert ausdrücklich DEMO_ALLOW_PRODUCTION=true",
      ],
    };
  }
  return {
    ok: true,
    config: {
      mode: env.APP_MODE,
      isDemo: env.APP_MODE === "demo",
      publicDemo: env.PUBLIC_DEMO && env.APP_MODE === "demo" ? { staffPassword: env.SEED_STAFF_PASSWORD } : undefined,
      isStaging: env.APP_STAGE === "staging",
      baseUrl: env.APP_BASE_URL.replace(/\/$/, ""),
      supabase: {
        url: env.NEXT_PUBLIC_SUPABASE_URL,
        publishableKey: env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
        secretKey: env.SUPABASE_SECRET_KEY,
      },
      assistant: {
        provider: env.ASSISTANT_PROVIDER,
        available: availableProviders(env),
        anthropicApiKey: env.ANTHROPIC_API_KEY,
        anthropicModel: env.ANTHROPIC_MODEL,
        openaiApiKey: env.OPENAI_API_KEY,
        openaiModel: env.OPENAI_MODEL,
        maxToolCalls: env.ASSISTANT_MAX_TOOL_CALLS,
        timeoutMs: env.ASSISTANT_TIMEOUT_MS,
        maxHistoryMessages: env.ASSISTANT_MAX_HISTORY_MESSAGES,
        dailyModelCallLimit: env.ASSISTANT_DAILY_MODEL_CALL_LIMIT,
      },
      calendar: {
        google: env.GOOGLE_OAUTH_CLIENT_ID && env.GOOGLE_OAUTH_CLIENT_SECRET ? { clientId: env.GOOGLE_OAUTH_CLIENT_ID, clientSecret: env.GOOGLE_OAUTH_CLIENT_SECRET } : undefined,
        microsoft:
          env.MICROSOFT_OAUTH_CLIENT_ID && env.MICROSOFT_OAUTH_CLIENT_SECRET
            ? { clientId: env.MICROSOFT_OAUTH_CLIENT_ID, clientSecret: env.MICROSOFT_OAUTH_CLIENT_SECRET, tenant: env.MICROSOFT_OAUTH_TENANT }
            : undefined,
      },
      smtp: env.SMTP_HOST && env.SMTP_FROM
        ? { host: env.SMTP_HOST, port: env.SMTP_PORT, secure: env.SMTP_SECURE || env.SMTP_PORT === 465, user: env.SMTP_USER, password: env.SMTP_PASSWORD, from: env.SMTP_FROM.trim() }
        : undefined,
      cronSecret: env.CRON_SECRET,
      turnstile: env.NEXT_PUBLIC_TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET_KEY ? { siteKey: env.NEXT_PUBLIC_TURNSTILE_SITE_KEY, secretKey: env.TURNSTILE_SECRET_KEY } : undefined,
      redisUrl: env.REDIS_URL,
      sentryDsn: env.SENTRY_DSN,
      encryptionKey: env.APP_ENCRYPTION_KEY,
      magicline: { baseUrl: env.MAGICLINE_API_BASE_URL, apiKey: env.MAGICLINE_API_KEY },
      signupEnabled: env.SIGNUP_ENABLED,
      stripe: {
        secretKey: env.STRIPE_SECRET_KEY,
        webhookSecret: env.STRIPE_WEBHOOK_SECRET,
        connectWebhookSecret: env.STRIPE_CONNECT_WEBHOOK_SECRET,
        chainCouponId: env.STRIPE_CHAIN_COUPON_ID,
        automaticTax: env.STRIPE_AUTOMATIC_TAX,
      },
      meta: {
        appId: env.META_APP_ID,
        embeddedSignupConfigId: env.META_EMBEDDED_SIGNUP_CONFIG_ID,
        appSecret: env.META_APP_SECRET,
        webhookVerifyToken: env.META_WEBHOOK_VERIFY_TOKEN,
        graphVersion: env.META_GRAPH_VERSION,
      },
      chatwoot: {
        baseUrl: env.CHATWOOT_BASE_URL?.replace(/\/$/, ""),
        publicUrl: (env.CHATWOOT_PUBLIC_URL ?? env.CHATWOOT_BASE_URL)?.replace(/\/$/, ""),
        platformToken: env.CHATWOOT_PLATFORM_TOKEN,
      },
      costs: (() => {
        const whatsapp: WhatsAppPrices = {
          marketingEur: env.META_PRICE_MARKETING_EUR ?? env.COST_WHATSAPP_TEMPLATE_EUR ?? DEFAULT_WHATSAPP_PRICES.marketingEur,
          utilityEur: env.META_PRICE_UTILITY_EUR ?? DEFAULT_WHATSAPP_PRICES.utilityEur,
          serviceEur: env.META_PRICE_SERVICE_EUR ?? DEFAULT_WHATSAPP_PRICES.serviceEur,
          freeServicePerMonth: env.META_FREE_SERVICE_CONVERSATIONS ?? DEFAULT_WHATSAPP_PRICES.freeServicePerMonth,
        };
        const model: NonNullable<AppConfig["costs"]["model"]> = {};
        if (env.ANTHROPIC_PRICE_INPUT_EUR_PER_MTOK !== undefined && env.ANTHROPIC_PRICE_OUTPUT_EUR_PER_MTOK !== undefined) {
          model.anthropic = {
            inputPerMTok: env.ANTHROPIC_PRICE_INPUT_EUR_PER_MTOK,
            outputPerMTok: env.ANTHROPIC_PRICE_OUTPUT_EUR_PER_MTOK,
            cacheReadPerMTok: env.ANTHROPIC_PRICE_CACHE_READ_EUR_PER_MTOK,
            cacheWritePerMTok: env.ANTHROPIC_PRICE_CACHE_WRITE_EUR_PER_MTOK,
          };
        }
        if (env.OPENAI_PRICE_INPUT_EUR_PER_MTOK !== undefined && env.OPENAI_PRICE_OUTPUT_EUR_PER_MTOK !== undefined) {
          model.openai = {
            inputPerMTok: env.OPENAI_PRICE_INPUT_EUR_PER_MTOK,
            outputPerMTok: env.OPENAI_PRICE_OUTPUT_EUR_PER_MTOK,
            cacheReadPerMTok: env.OPENAI_PRICE_CACHED_INPUT_EUR_PER_MTOK,
          };
        }
        return { whatsappTemplateEur: whatsapp.marketingEur, modelEurPer1kTokens: env.COST_MODEL_EUR_PER_1K_TOKENS, model, whatsapp };
      })(),
    },
  };
}

let cached: ConfigResult | undefined;

export function getConfigResult(): ConfigResult {
  if (!cached) cached = parseConfig(process.env);
  return cached;
}

export class ConfigurationError extends Error {
  constructor() {
    super("Die Anwendung ist nicht vollständig konfiguriert.");
    this.name = "ConfigurationError";
  }
}

/** Für Server Actions/Route Handler: wirft bei fehlender Konfiguration. */
export function getConfig(): AppConfig {
  const result = getConfigResult();
  if (!result.ok) throw new ConfigurationError();
  return result.config;
}
