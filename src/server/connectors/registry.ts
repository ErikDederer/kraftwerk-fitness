import { BRANCH_SOFTWARE, BRANCH_SOFTWARE_SUMMARY } from "@/server/branch-software/catalog";
import "server-only";
import type { AppConfig } from "@/server/config";
import type { Db } from "@/server/supabase/clients";
import { listConnections, type ConnectionRow } from "./store";

/**
 * Verzeichnis der Anbindungen und ihr Zustand für die Karte „Verbindungen“.
 * - server: von Tresen für alle Betriebe eingerichtet (Sprachmodell, Zahlungen, E-Mail) – Zustand aus der Konfiguration
 * - business: je Betrieb verbunden (Kalender, Branchensoftware …) – Zustand aus `connections`
 * Fehlt etwas, steht dort ein verständlicher Satz – nie ein stiller Ersatz.
 */

export type ConnectorCategory = "ki" | "zahlung" | "kalender" | "software" | "email" | "werbung";
export const CATEGORY_LABEL: Record<ConnectorCategory, string> = {
  ki: "Assistentin",
  zahlung: "Zahlung",
  kalender: "Kalender",
  software: "Branchensoftware",
  email: "E-Mail",
  werbung: "Werbung",
};

export type ConnectorState = "connected" | "error" | "not_connected" | "unavailable";

export type ConnectorView = {
  key: string;
  name: string;
  category: ConnectorCategory;
  state: ConnectorState;
  /** Ein Satz: was die Verbindung tut bzw. was fehlt und was zu tun ist */
  detail: string;
  accountLabel?: string | null;
  lastSyncAt?: string | null;
  /** Je Betrieb verbindbar (Knopf „Verbinden“/„Trennen“) */
  manageable: boolean;
};

/** Je Betrieb verbindbare Anbieter. `ready(config)` = Server-Voraussetzungen (z. B. OAuth-Client) sind gesetzt. */
export type BusinessConnector = {
  key: string;
  name: string;
  category: ConnectorCategory;
  /** Was die Verbindung bringt – ein Satz für Inhaber·innen */
  summary: string;
  ready: (config: AppConfig) => boolean;
  /** Nur für bestimmte Branchen sinnvoll (leer = alle) */
  branches?: string[];
  /** Nur für bestimmte Buchungsmodelle (leer = alle) – ein Betrieb ohne Kalender braucht keinen Kalender-Abgleich */
  models?: ("slot" | "stay" | "lead")[];
};

const BUSINESS_CONNECTORS: BusinessConnector[] = [
  {
    key: "google_calendar",
    name: "Google Kalender",
    category: "kalender",
    summary: "Was in deinem Google Kalender steht, bietet die Assistentin nicht an – und neue Buchungen erscheinen dort.",
    ready: (c) => Boolean(c.calendar?.google && c.encryptionKey && !c.isDemo),
    models: ["slot", "stay"],
  },
  {
    key: "microsoft_calendar",
    name: "Outlook / Microsoft 365",
    category: "kalender",
    summary: "Was in deinem Outlook-Kalender steht, bietet die Assistentin nicht an – und neue Buchungen erscheinen dort.",
    ready: (c) => Boolean(c.calendar?.microsoft && c.encryptionKey && !c.isDemo),
    models: ["slot", "stay"],
  },
  {
    key: "meta",
    name: "Meta: Vorlagen & Lead-Anzeigen",
    category: "werbung",
    summary: "Übernimmt den Freigabe-Status deiner WhatsApp-Vorlagen und legt Leads aus Lead-Anzeigen als Kontakte an.",
    ready: (c) => Boolean(c.encryptionKey && !c.isDemo),
  },
  // Branchensoftware: vorbereitet, aber noch nicht umgesetzt (docs/INTEGRATIONS.md, src/server/branch-software).
  // Solange `ready` false liefert, zeigt die Karte „Verbindungen“ den Eintrag ohne Knopf – nie einen stillen Ersatz.
  ...BRANCH_SOFTWARE.map(
    (b): BusinessConnector => ({
      key: b.key,
      name: b.name,
      category: "software",
      summary: `${BRANCH_SOFTWARE_SUMMARY[b.kind].replace("{name}", b.name)} Bis dahin: Trag unter Assistentin → Verhalten deinen Buchungslink ein.`,
      ready: () => false,
      branches: [...b.branches],
    }),
  ),
];

/** Spätere Aufgaben (Kalender, Branchensoftware …) melden ihre Anbieter hier an. */
export function registerBusinessConnector(def: BusinessConnector) {
  if (!BUSINESS_CONNECTORS.some((c) => c.key === def.key)) BUSINESS_CONNECTORS.push(def);
}
export function businessConnectors(branchCode?: string, model?: "slot" | "stay" | "lead"): BusinessConnector[] {
  return BUSINESS_CONNECTORS.filter(
    (c) => (!c.branches?.length || (branchCode !== undefined && c.branches.includes(branchCode))) && (!c.models?.length || model === undefined || c.models.includes(model)),
  );
}

/** Zustand der von Tresen eingerichteten Dienste – aus der Konfiguration, ohne Werte preiszugeben. */
export function serverConnectorViews(config: AppConfig): ConnectorView[] {
  const a = config.assistant;
  const model: ConnectorView =
    a.provider === "anthropic"
      ? { key: "model", name: "Sprachmodell", category: "ki", state: "connected", detail: `Deine Assistentin antwortet mit ${a.anthropicModel ?? "Claude"} (Anthropic).`, manageable: false }
      : a.provider === "openai"
        ? { key: "model", name: "Sprachmodell", category: "ki", state: "connected", detail: `Deine Assistentin antwortet mit ${a.openaiModel ?? "OpenAI"}.`, manageable: false }
        : {
            key: "model",
            name: "Sprachmodell",
            category: "ki",
            state: "not_connected",
            detail: config.isDemo
              ? "Demo: Die Assistentin antwortet nach festen Regeln, ohne Sprachmodell."
              : "Noch nicht freigeschaltet – die Assistentin antwortet nach festen Regeln. Wir schalten das Sprachmodell für dich frei.",
            manageable: false,
          };
  const stripeReady = Boolean(config.stripe?.secretKey && config.stripe?.webhookSecret);
  const stripe: ConnectorView = {
    key: "stripe",
    name: "Online-Zahlung",
    category: "zahlung",
    state: stripeReady ? "connected" : "not_connected",
    detail: stripeReady
      ? "Abo, Rechnungen und Zahlungsart verwaltest du unter „Tarif & Budget“."
      : config.isDemo
        ? "Demo: Es werden keine Zahlungen ausgelöst."
        : "Online-Zahlung wird gerade für dich eingerichtet – dein Test läuft unverändert weiter.",
    manageable: false,
  };
  const email: ConnectorView = {
    key: "email",
    name: "E-Mail an dich",
    category: "email",
    state: config.smtp && !config.isDemo ? "connected" : "not_connected",
    detail: config.isDemo
      ? "Demo: Es werden keine E-Mails verschickt."
      : config.smtp
        ? "Budgetwarnungen und neue Anfragen bekommst du per E-Mail."
        : "E-Mails richten wir gerade ein – Budgetwarnungen und neue Anfragen siehst du bis dahin auf „Start“.",
    manageable: false,
  };
  return [model, stripe, email];
}

function viewFor(def: BusinessConnector, row: ConnectionRow | undefined, config: AppConfig): ConnectorView {
  const base = { key: def.key, name: def.name, category: def.category };
  if (row && row.status === "connected") {
    return { ...base, state: "connected", detail: def.summary, accountLabel: row.accountLabel, lastSyncAt: row.lastSyncAt, manageable: true };
  }
  if (row && row.status === "error") {
    return { ...base, state: "error", detail: row.lastError ?? "Die Verbindung ist gestört. Bitte neu verbinden.", accountLabel: row.accountLabel, lastSyncAt: row.lastSyncAt, manageable: true };
  }
  if (!def.ready(config)) {
    const why = config.isDemo ? "In der Demo lässt sich kein Konto verbinden." : "Diese Verbindung schalten wir gerade frei.";
    return { ...base, state: "unavailable", detail: `${def.summary} ${why}`, manageable: false };
  }
  return { ...base, state: "not_connected", detail: def.summary, manageable: true };
}

/** Alles für die Karte „Verbindungen“: erst die Anbindungen des Betriebs, dann die Dienste von Tresen. */
export async function getConnectorOverview(db: Db, config: AppConfig, businessId: string, branchCode: string, model?: "slot" | "stay" | "lead"): Promise<ConnectorView[]> {
  const defs = businessConnectors(branchCode, model);
  const rows = defs.length ? await listConnections(db, businessId) : [];
  const deposits: ConnectorView[] = [];
  if (model !== "lead") {
    const { data } = await db.from("businesses").select("stripe_account_status").eq("id", businessId).maybeSingle();
    deposits.push(depositConnectorView(config, data?.stripe_account_status ?? "none"));
  }
  return [...defs.map((d) => viewFor(d, rows.find((r) => r.provider === d.key), config)), ...deposits, ...serverConnectorViews(config)];
}

/** Anzahlungen: eigenes Stripe-Konto des Betriebs (Connect). Zustand aus `businesses.stripe_account_status`. */
export function depositConnectorView(config: AppConfig, status: string): ConnectorView {
  const base = { key: "anzahlung", name: "Anzahlungen (dein Stripe-Konto)", category: "zahlung" as const };
  if (config.isDemo || !config.stripe?.secretKey || !config.stripe.connectWebhookSecret) {
    return {
      ...base,
      state: "unavailable",
      detail: `Kund·innen zahlen bei der Buchung eine Anzahlung – direkt auf dein Konto. ${config.isDemo ? "In der Demo lässt sich kein Konto verbinden." : "Diese Verbindung schalten wir gerade frei."}`,
      manageable: false,
    };
  }
  if (status === "active") {
    return { ...base, state: "connected", detail: "Kund·innen zahlen die Anzahlung direkt auf dein Stripe-Konto. Beträge je Leistung legst du unten fest.", manageable: true };
  }
  if (status === "onboarding" || status === "restricted") {
    return {
      ...base,
      state: "error",
      detail: status === "restricted" ? "Stripe braucht noch Angaben von dir, bevor Zahlungen möglich sind." : "Die Einrichtung bei Stripe ist noch nicht abgeschlossen.",
      manageable: true,
    };
  }
  return { ...base, state: "not_connected", detail: "Kund·innen zahlen bei der Buchung eine Anzahlung – direkt auf dein Konto. Das schützt vor Terminen, zu denen niemand kommt.", manageable: true };
}
