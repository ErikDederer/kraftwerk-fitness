-- Kunden zurückholen: Tempo als „Nachrichten pro Tag“ (statt nur Paketgröße je Scheduler-Takt).
-- NULL = kein Tageslimit (bestehende Kampagnen verhalten sich wie bisher).
alter table public.campaigns
  add column daily_limit integer check (daily_limit between 1 and 1000);

comment on column public.campaigns.daily_limit is
  'Höchstens so viele Werbe-Nachrichten je Berliner Kalendertag; der Scheduler sendet weiter in kleinen Paketen (batch_size).';
