/**
 * Kennzahlen-Berechnungen (rein, unit-getestet).
 */

/** Anteil der Gespräche, die ohne Übergabe an das Team auskamen (0–100, gerundet). */
export function aiResolutionRate(conversations: number, handoffs: number): number | null {
  if (conversations <= 0) return null;
  return Math.round(Math.max(0, Math.min(1, 1 - handoffs / conversations)) * 100);
}

/** Median der Antwortzeit (Sekunden) – je Kundennachricht bis zur nächsten Assistenz-Antwort. */
export function medianResponseSeconds(messages: { role: string; createdAt: string; conversationId: string }[]): number | null {
  const byConv = new Map<string, { role: string; t: number }[]>();
  for (const m of messages) {
    const list = byConv.get(m.conversationId) ?? [];
    list.push({ role: m.role, t: new Date(m.createdAt).getTime() });
    byConv.set(m.conversationId, list);
  }
  const durations: number[] = [];
  for (const list of byConv.values()) {
    list.sort((a, b) => a.t - b.t);
    let pending: number | null = null;
    for (const m of list) {
      if (m.role === "customer" && pending === null) pending = m.t;
      else if (m.role === "assistant" && pending !== null) {
        durations.push((m.t - pending) / 1000);
        pending = null;
      } else if (m.role === "staff") pending = null;
    }
  }
  if (!durations.length) return null;
  durations.sort((a, b) => a - b);
  const mid = Math.floor(durations.length / 2);
  return durations.length % 2 ? durations[mid] : (durations[mid - 1] + durations[mid]) / 2;
}

/** Eingesparte Arbeitszeit und Kosten durch Antworten der Assistenz (Annahmen pro Betrieb). */
export function savings(assistantReplies: number, minutesPerReply: number, hourlyRateEur: number) {
  const hours = (assistantReplies * minutesPerReply) / 60;
  return { hours: Math.round(hours * 10) / 10, eur: Math.round(hours * hourlyRateEur * 100) / 100 };
}

/** Präsentationsmodus: Namen durch neutrale Bezeichnungen ersetzen (stabil je Name). */
export function maskName(name: string, index: number): string {
  void name;
  return `Kontakt ${String.fromCharCode(65 + (index % 26))}`;
}

/** Meta-Preise für WhatsApp (je Gespräch bzw. Vorlage). Konfigurierbar über META_PRICE_* – hier nur Standardwerte. */
export type WhatsAppPrices = {
  /** Marketing-Vorlage (vom Betrieb begonnen) */
  marketingEur: number;
  /** Utility-Vorlage (z. B. Terminbestätigung außerhalb des Service-Fensters) */
  utilityEur: number;
  /** Service-Gespräch (von Kund·innen begonnen) nach dem Freikontingent */
  serviceEur: number;
  /** Kostenlose Service-Gespräche je Monat */
  freeServicePerMonth: number;
};

/** Standard: Meta-Preisliste Deutschland (Stand der Produktplanung). */
export const DEFAULT_WHATSAPP_PRICES: WhatsAppPrices = {
  marketingEur: 0.1131,
  utilityEur: 0.0456,
  serviceEur: 0.0456,
  freeServicePerMonth: 1000,
};

export type ChannelCounts = {
  /** WhatsApp-Gespräche, die Kund·innen selbst begonnen haben (Service-Fenster) */
  whatsappCustomerStarted: number;
  /** Vom Betrieb mit Marketing-Vorlage begonnene WhatsApp-Gespräche */
  whatsappMarketing: number;
  /** Instagram, Messenger, Website-Chat: von Meta nicht berechnet */
  freeChannels: number;
};

/**
 * Was Kund·innen-Gespräche im Service-Fenster gegenüber Marketing-Vorlagen sparen.
 * Vergleich: hätte der Betrieb jedes dieser Gespräche selbst mit einer Marketing-Vorlage begonnen.
 */
export function whatsappSavings(c: ChannelCounts, p: WhatsAppPrices) {
  const round = (v: number) => Math.round(v * 100) / 100;
  const billableService = Math.max(0, c.whatsappCustomerStarted - p.freeServicePerMonth);
  const serviceCostEur = round(billableService * p.serviceEur);
  const avoidedMarketingEur = round(c.whatsappCustomerStarted * p.marketingEur);
  return {
    serviceCostEur,
    freeServiceUsed: Math.min(c.whatsappCustomerStarted, p.freeServicePerMonth),
    freeServiceLeft: Math.max(0, p.freeServicePerMonth - c.whatsappCustomerStarted),
    avoidedMarketingEur,
    savedEur: round(avoidedMarketingEur - serviceCostEur),
    marketingCostEur: round(c.whatsappMarketing * p.marketingEur),
  };
}

/** Ordnet Gespräche nach Kanal und Starter (erste Nachricht) für die Ersparnis. */
export function countChannelStarts(
  conversations: { id: string; channel: string }[],
  firstRoleByConversation: Map<string, string>,
): ChannelCounts {
  const counts: ChannelCounts = { whatsappCustomerStarted: 0, whatsappMarketing: 0, freeChannels: 0 };
  for (const c of conversations) {
    const first = firstRoleByConversation.get(c.id);
    if (!first) continue;
    if (c.channel === "whatsapp") {
      if (first === "customer") counts.whatsappCustomerStarted += 1;
      else counts.whatsappMarketing += 1;
    } else if (c.channel === "instagram" || c.channel === "facebook" || c.channel === "web") {
      counts.freeChannels += 1;
    }
  }
  return counts;
}

/**
 * Hochrechnung eines Monatswerts: bisheriger Wert ÷ vergangene Tage × Tage im Monat (Berliner Kalendertage).
 * `periodStart` ist der Monatserste (YYYY-MM-DD), `today` der heutige Tag (YYYY-MM-DD).
 */
export function monthProjection(valueSoFar: number, periodStart: string, today: string) {
  const [y, m] = periodStart.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const elapsed = Math.min(daysInMonth, Math.max(1, Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${periodStart}T00:00:00Z`)) / 86_400_000) + 1));
  return {
    projectedEur: Math.round(((valueSoFar / elapsed) * daysInMonth) * 100) / 100,
    elapsedDays: elapsed,
    daysInMonth,
    /** In den ersten Tagen ist die Hochrechnung nur grob */
    rough: elapsed < 7,
  };
}
