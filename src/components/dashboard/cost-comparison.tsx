import { Scale } from "lucide-react";
import { compareCosts } from "@/domain/cost-comparison";
import { CostComparisonForm } from "./cost-comparison-form";

const eur = (v: number) => new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(v);

/**
 * „Bisherige Lösung vs. Tresen AI“: Die Inhaberin trägt ein, was sie bisher im Monat zahlt
 * (Aushilfe am Empfang, Telefonservice, andere Software) – daneben steht ihr Tarif. Ehrlich in beide Richtungen.
 */
export function CostComparison({
  comparisonEur,
  planName,
  planPriceEur,
  canEdit,
}: {
  comparisonEur: number | null;
  planName: string | null;
  planPriceEur: number | null;
  canEdit: boolean;
}) {
  // Ohne Tarif (Team-Rolle sieht keine Abrechnung) oder ohne Wert und ohne Bearbeitungsrecht: nichts zu zeigen
  if (planPriceEur === null || (comparisonEur === null && !canEdit)) return null;
  const result = comparisonEur === null ? null : compareCosts(comparisonEur, planPriceEur);

  return (
    <section className="rounded-xl border bg-card p-4" aria-labelledby="cost-comparison">
      <h2 id="cost-comparison" className="flex items-center gap-2 font-semibold">
        <Scale className="size-4" aria-hidden /> Bisherige Lösung vs. Tresen AI
      </h2>
      {result ? (
        <div className="mt-3 grid gap-4 sm:grid-cols-3">
          <div>
            <p className="text-sm text-muted-foreground">Bisherige Lösung</p>
            <p className="text-2xl font-semibold tabular-nums">{eur(comparisonEur!)}</p>
            <p className="text-xs text-muted-foreground">im Monat, deine Angabe</p>
          </div>
          <div>
            <p className="text-sm text-muted-foreground">Tresen AI{planName ? ` (${planName})` : ""}</p>
            <p className="text-2xl font-semibold tabular-nums">{eur(planPriceEur)}</p>
            <p className="text-xs text-muted-foreground">im Monat, inkl. Nutzungsbudget</p>
          </div>
          <div>
            <p className="text-sm text-muted-foreground">{result.cheaper ? "Du sparst" : result.differenceEur === 0 ? "Unterschied" : "Mehrkosten"}</p>
            <p className="text-2xl font-semibold tabular-nums">{eur(Math.abs(result.differenceEur))}</p>
            <p className="text-xs text-muted-foreground">
              {result.cheaper
                ? `im Monat${result.percent !== null ? ` – ${result.percent} % weniger` : ""}`
                : result.differenceEur === 0
                  ? "gleiche Kosten – dafür rund um die Uhr erreichbar"
                  : "im Monat – dafür rund um die Uhr erreichbar; die gesparte Arbeitszeit steht oben"}
            </p>
          </div>
        </div>
      ) : (
        <p className="mt-2 text-sm text-muted-foreground">Trag ein, was dich Erreichbarkeit bisher im Monat kostet – dann siehst du den Vergleich mit deinem Tarif.</p>
      )}
      {canEdit && (
        <details className="mt-3 text-sm" open={comparisonEur === null}>
          <summary className="cursor-pointer text-muted-foreground hover:text-foreground">{comparisonEur === null ? "Vergleichswert eintragen" : "Vergleichswert ändern"}</summary>
          <div className="mt-2">
            <CostComparisonForm value={comparisonEur} />
          </div>
        </details>
      )}
    </section>
  );
}
