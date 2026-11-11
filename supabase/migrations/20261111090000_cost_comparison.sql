-- Aufgabe 38: Kostenvergleich „bisherige Lösung vs. Tresen AI“.
-- Der Vergleichswert ist eine Angabe der Inhaberin (z. B. Aushilfe am Empfang, Telefonservice, andere Software).
alter table public.businesses
  add column savings_comparison_monthly_eur numeric(8, 2)
    check (savings_comparison_monthly_eur is null or (savings_comparison_monthly_eur >= 0 and savings_comparison_monthly_eur <= 100000));
comment on column public.businesses.savings_comparison_monthly_eur is
  'Monatliche Kosten der bisherigen Lösung (Angabe der Inhaberin) für den Kostenvergleich auf „Start“.';
grant select (savings_comparison_monthly_eur), update (savings_comparison_monthly_eur) on public.businesses to authenticated;
