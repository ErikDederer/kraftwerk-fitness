-- Aufgabe 54: Wochenbericht per E-Mail an Inhaber·in und Admins – montags, je Betrieb und Woche höchstens einmal.
-- Der Bericht enthält nur Zahlen, keine Namen oder Inhalte von Kund·innen.
-- Idempotent geschrieben: darf mehrfach laufen (z. B. von Hand eingespielt in der öffentlichen Demo).

alter table public.businesses add column if not exists weekly_report_enabled boolean not null default true;
grant select (weekly_report_enabled) on public.businesses to authenticated;

create table if not exists public.weekly_reports (
  business_id uuid not null references public.businesses (id) on delete cascade,
  week_start date not null,
  status text not null default 'sent' check (status in ('sent', 'empty')),
  created_at timestamptz not null default now(),
  primary key (business_id, week_start)
);
comment on table public.weekly_reports is 'Merker: Wochenbericht für diese Woche wurde verschickt (oder es gab nichts zu berichten).';
alter table public.weekly_reports enable row level security;
drop policy if exists weekly_reports_select on public.weekly_reports;
create policy weekly_reports_select on public.weekly_reports for select to authenticated
  using (business_id in (select private.member_business_ids()));
revoke all on public.weekly_reports from anon, authenticated;
grant select on public.weekly_reports to authenticated;

/* Kennzahlen einer Woche (ohne Testkontakte). Nur Zahlen – nichts Personenbezogenes. */
create or replace function public.weekly_report_stats(p_business_id uuid, p_from timestamptz, p_to timestamptz)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'conversations', (
      select count(distinct m.conversation_id) from public.messages m
        join public.conversations v on v.id = m.conversation_id
        join public.contacts c on c.id = v.contact_id
       where m.business_id = p_business_id and m.role = 'customer' and m.created_at >= p_from and m.created_at < p_to and not c.is_test),
    'assistant_replies', (
      select count(*) from public.messages m
        join public.conversations v on v.id = m.conversation_id
        join public.contacts c on c.id = v.contact_id
       where m.business_id = p_business_id and m.role = 'assistant' and m.created_at >= p_from and m.created_at < p_to and not c.is_test),
    'bookings', (
      select count(*) from public.bookings b
       where b.business_id = p_business_id and not b.is_test and b.created_at >= p_from and b.created_at < p_to),
    'bookings_by_assistant', (
      select count(*) from public.bookings b
       where b.business_id = p_business_id and not b.is_test and b.created_by = 'assistant' and b.created_at >= p_from and b.created_at < p_to),
    'inquiries', (
      select count(*) from public.inquiries i
       where i.business_id = p_business_id and not i.is_test and i.created_at >= p_from and i.created_at < p_to),
    'open_handoffs', (
      select count(*) from public.conversations v
        join public.contacts c on c.id = v.contact_id
       where v.business_id = p_business_id and v.status = 'team_required' and not c.is_test)
  );
$$;
revoke all on function public.weekly_report_stats(uuid, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.weekly_report_stats(uuid, timestamptz, timestamptz) to service_role;
