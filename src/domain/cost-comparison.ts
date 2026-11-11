/** Kostenvergleich „bisherige Lösung vs. Tresen AI“ – bewusst nur Monatsbeträge, keine Hochrechnung. */
export type CostComparisonResult = { differenceEur: number; cheaper: boolean; percent: number | null };

export function compareCosts(previousMonthlyEur: number, tresenMonthlyEur: number): CostComparisonResult {
  const differenceEur = Math.round((previousMonthlyEur - tresenMonthlyEur) * 100) / 100;
  return {
    differenceEur,
    cheaper: differenceEur > 0,
    percent: previousMonthlyEur > 0 ? Math.round((differenceEur / previousMonthlyEur) * 100) : null,
  };
}
