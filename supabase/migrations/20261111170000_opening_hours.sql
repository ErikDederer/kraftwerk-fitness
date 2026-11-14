-- Aufgabe 52: Öffnungszeiten je Wochentag, Feiertage je Bundesland und Betriebsferien – strukturiert,
-- damit die Assistentin ehrlich sagen kann, wann das Team wieder da ist.
-- Idempotent geschrieben: darf mehrfach laufen (z. B. von Hand eingespielt in der öffentlichen Demo).

alter table public.businesses
  add column if not exists federal_state text check (federal_state is null or federal_state in
    ('BW', 'BY', 'BE', 'BB', 'HB', 'HH', 'HE', 'MV', 'NI', 'NW', 'RP', 'SL', 'SN', 'ST', 'SH', 'TH')),
  add column if not exists closed_on_holidays boolean not null default true;
comment on column public.businesses.federal_state is 'Bundesland für gesetzliche Feiertage (leer = nur bundesweite Feiertage)';
grant select (federal_state, closed_on_holidays) on public.businesses to authenticated;

create table if not exists public.opening_hours (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  weekday smallint not null check (weekday between 1 and 7),
  opens time not null,
  closes time not null,
  check (closes > opens)
);
comment on table public.opening_hours is 'Öffnungszeiten je Wochentag (1 = Montag); mehrere Zeiträume je Tag möglich (Mittagspause).';
create index if not exists opening_hours_business_idx on public.opening_hours (business_id, weekday, opens);

create table if not exists public.closures (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  date_from date not null,
  date_to date not null,
  label text not null default 'Betriebsferien' check (char_length(label) between 1 and 60),
  created_at timestamptz not null default now(),
  check (date_to >= date_from and date_to - date_from <= 366)
);
comment on table public.closures is 'Geschlossene Tage außerhalb der Feiertage (Betriebsferien, Brückentage).';
create index if not exists closures_business_idx on public.closures (business_id, date_to);

alter table public.opening_hours enable row level security;
alter table public.closures enable row level security;
-- Lesen: Team des Betriebs. Schreiben nur über Serveraktionen der Leitung (Service-Rolle).
drop policy if exists opening_hours_select on public.opening_hours;
create policy opening_hours_select on public.opening_hours for select to authenticated
  using (business_id in (select private.member_business_ids()));
drop policy if exists closures_select on public.closures;
create policy closures_select on public.closures for select to authenticated
  using (business_id in (select private.member_business_ids()));
revoke all on public.opening_hours, public.closures from anon, authenticated;
grant select on public.opening_hours, public.closures to authenticated;
