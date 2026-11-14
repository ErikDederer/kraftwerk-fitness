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
  // Branchensoftware: vorbereitet, aber noch nicht umgesetzt (docs/INTEGRATIONS.md). Solange `ready` false liefert,
  // zeigt die Karte „Verbindungen“ den Eintrag ohne Knopf – nie einen stillen Ersatz. Bis dahin: externer Buchungslink.
  ...(
    [
      ["shore", "Shore", ["friseur", "kosmetik", "naegel", "massage", "hundesalon"], "Termine in Shore bleiben führend: Die Assistentin liest dort freie Zeiten und trägt Buchungen ein."],
      ["beds24", "Beds24", ["hotel", "pension", "motel", "ferienwohnung", "camping"], "Belegung und Buchungen laufen über Beds24 – ohne Doppelbuchungen mit Portalen."],
      ["apaleo", "Apaleo", ["hotel", "pension", "motel"], "Belegung und Buchungen laufen über Apaleo – ohne Doppelbuchungen mit Portalen."],
      ["resmio", "resmio", ["restaurant", "cafe", "bar"], "Tischreservierungen laufen über resmio: Die Assistentin sieht freie Tische und reserviert dort."],
      ["quandoo", "Quandoo", ["restaurant", "cafe", "bar"], "Tischreservierungen laufen über Quandoo: Die Assistentin sieht freie Tische und reserviert dort."],
    ] as const
  ).map(
    ([key, name, branches, text]): BusinessConnector => ({
      key,
      name,
      category: "software",
      summary: `${text} Bis dahin: Trag unter Assistentin → Verhalten deinen Buchungslink ein.`,
      ready: () => false,
      branches: [...branches],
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
  return [...defs.map((d) => viewFor(d, rows.find((r) => r.provider === d.key), config)), ...serverConnectorViews(config)];
}
