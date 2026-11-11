-- Aufgabe 44: Kalender – Google/Microsoft (Zwei-Wege-Abgleich der Belegung) und iCal-Export.

-- Verweis auf den Termin im externen Kalender (für Aktualisieren/Löschen und gegen doppeltes Anlegen)
alter table public.bookings
  add column external_provider text check (external_provider is null or external_provider in ('google_calendar', 'microsoft_calendar')),
  add column external_event_id text check (external_event_id is null or char_length(external_event_id) <= 1100);
comment on column public.bookings.external_event_id is 'ID des Termins im verbundenen Kalender (Google/Microsoft); leer = noch nicht übertragen.';

-- Abgleich-Job: bestätigte, noch nicht übertragene bzw. abgesagte, noch nicht entfernte Termine
create index bookings_calendar_push_idx on public.bookings (business_id, starts_at)
  where external_event_id is null and status = 'confirmed' and not is_test;
create index bookings_calendar_remove_idx on public.bookings (business_id)
  where external_event_id is not null and status = 'cancelled';

-- iCal-Abo: geheime Adresse je Betrieb (optional je Ressource). Gespeichert wird nur der Hash des Tokens.
create table public.calendar_feeds (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  resource_id uuid references public.resources (id) on delete cascade,
  token_hash text not null unique check (char_length(token_hash) = 64),
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
comment on table public.calendar_feeds is 'iCal-Abos (nur lesen): Wer die geheime Adresse kennt, sieht die Buchungen des Betriebs bzw. der Ressource.';
create index calendar_feeds_business_idx on public.calendar_feeds (business_id) where revoked_at is null;

alter table public.calendar_feeds enable row level security;
-- Inhaber·in/Admin sehen, welche Abos es gibt – nie den Token (nur der Hash liegt vor, und auch der bleibt serverseitig)
create policy calendar_feeds_select on public.calendar_feeds for select to authenticated
  using (business_id in (select private.admin_business_ids()));
revoke all on public.calendar_feeds from anon, authenticated;
grant select (id, business_id, resource_id, created_at, last_used_at, revoked_at) on public.calendar_feeds to authenticated;
