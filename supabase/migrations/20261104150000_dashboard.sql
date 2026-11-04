-- Dashboard: Annahmen für die WhatsApp-/Zeitersparnis (pro Studio einstellbar, sichtbar im Dashboard)
alter table public.studios
  add column savings_minutes_per_reply numeric(4, 1) not null default 3 check (savings_minutes_per_reply between 0 and 60),
  add column savings_hourly_rate_eur numeric(6, 2) not null default 18 check (savings_hourly_rate_eur between 0 and 200);
grant update (savings_minutes_per_reply, savings_hourly_rate_eur) on public.studios to authenticated;
