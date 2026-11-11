/**
 * Preis- und Budgetregeln (rein, ohne Datenbank – unit-getestet).
 * Tarife selbst sind Daten (Tabelle plans); hier nur die Rechenregeln.
 */

export type PlanRow = {
  code: string;
  name: string;
  monthly_price_cents: number;
  included_budget_cents: number;
  chain_discount_percent: number;
  features: string[];
};

/** Monatspreis eines Betriebs in einer Kette (Position 1 = erster Betrieb, ab 2 mit Rabatt). */
export function businessMonthlyPriceCents(plan: Pick<PlanRow, "monthly_price_cents" | "chain_discount_percent">, chainPosition: number): number {
  if (chainPosition <= 1) return plan.monthly_price_cents;
  return Math.round((plan.monthly_price_cents * (100 - plan.chain_discount_percent)) / 100);
}

/** Summe für eine Kette mit n Betriebe desselben Tarifs. */
export function chainMonthlyTotalCents(plan: Pick<PlanRow, "monthly_price_cents" | "chain_discount_percent">, businesses: number): number {
  let total = 0;
  for (let i = 1; i <= businesses; i++) total += businessMonthlyPriceCents(plan, i);
  return total;
}

export function hasFeature(plan: Pick<PlanRow, "features"> | null | undefined, feature: string): boolean {
  return Boolean(plan?.features.includes(feature));
}

/** Kalenderquartal in Europe/Berlin, z. B. "2026-Q4". */
export function quarterOf(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit" }).formatToParts(date);
  const year = parts.find((p) => p.type === "year")!.value;
  const month = Number(parts.find((p) => p.type === "month")!.value);
  return `${year}-Q${Math.ceil(month / 3)}`;
}

/** Erster Tag des Abrechnungsmonats (Europe/Berlin) als YYYY-MM-DD. */
export function periodStartOf(date: Date): string {
  const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
  return `${ymd.slice(0, 7)}-01`;
}

export type OveragePolicy = "stop_marketing" | "pay_as_you_go";

export type BudgetState = {
  budgetEur: number;
  spentEur: number;
  percent: number;
  /** Warnschwellen, die erreicht sind */
  thresholds: (80 | 100)[];
  /** Marketing (Kampagnen) erlaubt? Kundenantworten sind davon NIE betroffen. */
  marketingAllowed: boolean;
  overageEur: number;
};

export function budgetState(spentEur: number, budgetEur: number, policy: OveragePolicy): BudgetState {
  const percent = budgetEur > 0 ? (spentEur / budgetEur) * 100 : spentEur > 0 ? 100 : 0;
  const thresholds: (80 | 100)[] = [];
  if (percent >= 80) thresholds.push(80);
  if (percent >= 100) thresholds.push(100);
  const exceeded = percent >= 100;
  return {
    budgetEur,
    spentEur,
    percent: Math.round(percent * 10) / 10,
    thresholds,
    marketingAllowed: !exceeded || policy === "pay_as_you_go",
    overageEur: Math.max(0, Math.round((spentEur - budgetEur) * 100) / 100),
  };
}

/** Preise eines Modellanbieters in EUR je 1 Mio. Tokens – aus der Konfiguration, nie aus dem Code. */
export type ModelPrices = { inputPerMTok: number; outputPerMTok: number; cacheReadPerMTok?: number; cacheWritePerMTok?: number };

export type TokenUsage = { inputTokens: number; outputTokens: number; cacheReadTokens?: number; cacheWriteTokens?: number };

/**
 * Kosten eines Modellaufrufs aus Ein- und Ausgabe-Tokens. Cache-Lesen und -Schreiben haben eigene Sätze;
 * fehlen sie, gilt der Eingabepreis (vorsichtig gerechnet). Ohne Preise: 0 – dann greift ggf. die alte Pauschale.
 */
export function modelUsageCostEur(usage: TokenUsage, prices: ModelPrices | undefined): number {
  if (!prices) return 0;
  const eur =
    (usage.inputTokens * prices.inputPerMTok +
      usage.outputTokens * prices.outputPerMTok +
      (usage.cacheReadTokens ?? 0) * (prices.cacheReadPerMTok ?? prices.inputPerMTok) +
      (usage.cacheWriteTokens ?? 0) * (prices.cacheWritePerMTok ?? prices.inputPerMTok)) /
    1_000_000;
  return Math.round(eur * 1_000_000) / 1_000_000;
}

export function totalTokens(usage: TokenUsage): number {
  return usage.inputTokens + usage.outputTokens + (usage.cacheReadTokens ?? 0) + (usage.cacheWriteTokens ?? 0);
}

/** Kosten eines Modellaufrufs aus Tokens und dem konfigurierten Satz (EUR je 1.000 Tokens) – alte Pauschale. */
export function modelCallCostEur(tokens: number, eurPer1k: number | undefined): number {
  return eurPer1k ? Math.round((tokens / 1000) * eurPer1k * 1_000_000) / 1_000_000 : 0;
}

/** Vorlage mit Platzhaltern {{1}}, {{2}} … füllen (fehlende Werte → leer). */
export function renderTemplate(body: string, params: string[]): string {
  return body.replace(/\{\{(\d{1,2})\}\}/g, (_, n: string) => params[Number(n) - 1] ?? "");
}

export function firstName(displayName: string): string {
  const first = displayName.trim().split(/\s+/)[0] ?? "";
  return first.replace(/[^\p{L}'-]/gu, "").slice(0, 30);
}

/** Kosten des laufenden Monats nach Art – dieselben Daten wie der Budgetverbrauch. */
export type CostBreakdown = {
  modelEur: number;
  modelCalls: number;
  modelTokens: number;
  marketingEur: number;
  marketingMessages: number;
  serviceEur: number;
  serviceMessages: number;
};

const round2 = (v: number) => Math.round(v * 100) / 100;

/** Summiert Nutzungsereignisse; die Summe der Teile ist genau der Budgetverbrauch. */
/** Zeilen einzeln oder bereits je Art zusammengefasst (n = Anzahl Ereignisse, units/cost_eur = Summen). */
export function summarizeUsage(
  rows: { kind: string; units: number | null; cost_eur: number | string | null; n?: number | null }[],
): { spentEur: number; breakdown: CostBreakdown } {
  const b: CostBreakdown = { modelEur: 0, modelCalls: 0, modelTokens: 0, marketingEur: 0, marketingMessages: 0, serviceEur: 0, serviceMessages: 0 };
  let total = 0;
  for (const r of rows) {
    const cost = Number(r.cost_eur ?? 0);
    total += cost;
    if (r.kind === "model_call") {
      b.modelEur += cost;
      b.modelCalls += r.n ?? 1;
      b.modelTokens += r.units ?? 0;
    } else if (r.kind === "whatsapp_template") {
      b.marketingEur += cost;
      b.marketingMessages += r.units ?? 1;
    } else if (r.kind === "whatsapp_outbound" || r.kind === "whatsapp_utility") {
      // Hinweis-Vorlagen (Terminerinnerung außerhalb des 24-Stunden-Fensters) zählen zu den Service-Nachrichten
      b.serviceEur += cost;
      b.serviceMessages += r.units ?? 1;
    }
  }
  b.modelEur = round2(b.modelEur);
  b.marketingEur = round2(b.marketingEur);
  b.serviceEur = round2(b.serviceEur);
  return { spentEur: round2(total), breakdown: b };
}


/** Erster Tag des nächsten Quartals (Europe/Berlin), z. B. „1. Januar 2027“ – dann ist wieder eine Nachricht erlaubt. */
export function nextQuarterStartLabel(date: Date): string {
  const [year, q] = quarterOf(date).split("-Q").map(Number);
  const month = q * 3; // 0-basiert: erster Monat des nächsten Quartals
  const d = new Date(Date.UTC(month === 12 ? year + 1 : year, month % 12, 1, 12));
  return new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", day: "numeric", month: "long", year: "numeric" }).format(d);
}

/**
 * Warum bekommt niemand eine Nachricht? Ein verständlicher Satz je Grund (leere Liste, wenn jemand dabei ist).
 */
export function explainEmptyAudience(
  p: { eligible: number; blockedThisQuarter: number; withoutConsent: number },
  ctx: { kind: "reactivation" | "import"; inactiveDays: number; nextQuarter: string },
): string[] {
  if (p.eligible > 0) return [];
  const reasons: string[] = [];
  if (p.blockedThisQuarter > 0) {
    reasons.push(
      `${p.blockedThisQuarter} ${p.blockedThisQuarter === 1 ? "Person wurde" : "Personen wurden"} schon in diesem Quartal angeschrieben – nächste Möglichkeit ab ${ctx.nextQuarter}.`,
    );
  }
  if (p.withoutConsent > 0) {
    reasons.push(
      `${p.withoutConsent} ${p.withoutConsent === 1 ? "Person hat" : "Personen haben"} nicht in Werbung eingewilligt. Du kannst die Einwilligung in der Kontaktkarte erfassen.`,
    );
  }
  if (reasons.length === 0) {
    reasons.push(
      ctx.kind === "reactivation"
        ? `Niemand mit Telefonnummer war länger als ${ctx.inactiveDays} Tage nicht da. Probier einen kürzeren Zeitraum.`
        : "In deiner importierten Liste hat niemand in Werbung eingewilligt. Importiere eine Liste mit Einwilligung.",
    );
  }
  return reasons;
}
