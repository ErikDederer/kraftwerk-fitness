-- Aufgabe 50: Warteliste. Ist im gewünschten Zeitraum nichts frei, kann sich die Kundin im Chat vormerken lassen
-- (nur mit ausdrücklichem „Ja“). Wird etwas frei, bekommt die erste Person der Reihe EINE Nachricht; der Platz ist
-- für sie kurz reserviert (hold_until). Reagiert sie nicht, ist die nächste Person dran.

create table public.waitlist_entries (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  contact_id uuid not null references public.contacts (id) on delete cascade,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  service_id uuid not null references public.services (id) on delete cascade,
  date_from date not null,
  date_to date not null,
  time_of_day text not null default 'any' check (time_of_day in ('morning', 'midday', 'afternoon', 'evening', 'any')),
  party_size integer not null default 1 check (party_size between 1 and 500),
  status text not null default 'waiting' check (status in ('waiting', 'offered', 'booked', 'expired', 'cancelled')),
  -- Angebot: genau ein frei gewordener Platz, kurz reserviert
  offered_at timestamptz,
  hold_until timestamptz,
  held_resource_id uuid references public.resources (id) on delete set null,
  held_starts_at timestamptz,
  held_ends_at timestamptz,
  note text check (note is null or char_length(note) <= 120),
  is_test boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (date_to >= date_from and date_to - date_from <= 14)
);
comment on table public.waitlist_entries is 'Warteliste: Wunschzeitraum einer Kundin; bei frei werdendem Platz eine Nachricht, Platz kurz reserviert.';

create index waitlist_business_open_idx on public.waitlist_entries (business_id, created_at) where status in ('waiting', 'offered');
create index waitlist_contact_idx on public.waitlist_entries (contact_id);
create index waitlist_conversation_idx on public.waitlist_entries (conversation_id);
create index waitlist_service_idx on public.waitlist_entries (service_id);
create index waitlist_held_resource_idx on public.waitlist_entries (held_resource_id) where held_resource_id is not null;
-- je Kontakt und Leistung höchstens ein offener Eintrag je Starttag
create unique index waitlist_one_open_idx on public.waitlist_entries (business_id, contact_id, service_id, date_from)
  where status in ('waiting', 'offered');

create trigger touch_updated_at before update on public.waitlist_entries
  for each row execute function private.touch_updated_at();

alter table public.waitlist_entries enable row level security;
create policy waitlist_select on public.waitlist_entries for select to authenticated
  using (business_id in (select private.member_business_ids()));
revoke all on public.waitlist_entries from anon, authenticated;
grant select on public.waitlist_entries to authenticated;

/* Eintrag durch die Assistentin (nur Server). Betrieb, Kontakt und Gespräch kommen aus dem Serverkontext. */
create function public.join_waitlist(
  p_business_id uuid,
  p_contact_id uuid,
  p_conversation_id uuid,
  p_service_id uuid,
  p_date_from date,
  p_date_to date,
  p_time_of_day text,
  p_party_size integer
)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_is_test boolean;
  v_open integer;
begin
  select c.is_test into v_is_test from public.contacts c
   where c.id = p_contact_id and c.business_id = p_business_id and c.anonymized_at is null;
  if not found then return 'invalid'; end if;
  perform 1 from public.conversations c where c.id = p_conversation_id and c.business_id = p_business_id and c.contact_id = p_contact_id;
  if not found then return 'invalid'; end if;
  perform 1 from public.services s where s.id = p_service_id and s.business_id = p_business_id and s.active;
  if not found then return 'invalid'; end if;
  if p_date_to < (now() at time zone 'Europe/Berlin')::date then return 'past'; end if;

  select count(*) into v_open from public.waitlist_entries w
   where w.business_id = p_business_id and w.contact_id = p_contact_id and w.status in ('waiting', 'offered');
  if v_open >= 3 then return 'limit'; end if;

  begin
    insert into public.waitlist_entries (business_id, contact_id, conversation_id, service_id, date_from, date_to, time_of_day, party_size, is_test)
    values (p_business_id, p_contact_id, p_conversation_id, p_service_id, p_date_from, least(p_date_to, p_date_from + 14),
            coalesce(p_time_of_day, 'any'), greatest(coalesce(p_party_size, 1), 1), v_is_test);
  exception when unique_violation then
    return 'already';
  end;
  insert into public.audit_events (business_id, actor_type, action, entity_type, entity_id, details)
  values (p_business_id, 'assistant', 'waitlist.joined', 'conversation', p_conversation_id, jsonb_build_object('from', p_date_from, 'to', p_date_to));
  return 'joined';
end;
$$;
revoke all on function public.join_waitlist(uuid, uuid, uuid, uuid, date, date, text, integer) from public, anon, authenticated;
grant execute on function public.join_waitlist(uuid, uuid, uuid, uuid, date, date, text, integer) to service_role;

/*
 * Frei gewordenen Platz der ersten wartenden Person anbieten – atomar: Nachricht (Regeln wie bei Erinnerungen),
 * Reservierung bis p_hold_until und Gesprächszustand „wartet auf Ja“ (p_state, vom Server erzeugt).
 * Kann die Nachricht nicht gesendet werden (Fenster zu, abgemeldet), verfällt der Eintrag mit Begründung.
 */
create function public.offer_waitlist_slot(
  p_business_id uuid,
  p_entry_id uuid,
  p_now timestamptz,
  p_resource_id uuid,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_hold_until timestamptz,
  p_state jsonb,
  p_body text,
  p_template_body text default null,
  p_template_meta jsonb default null,
  p_template_cost_eur numeric default 0
)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v public.waitlist_entries;
  v_outcome text;
begin
  select * into v from public.waitlist_entries where id = p_entry_id and business_id = p_business_id for update;
  if not found or v.status <> 'waiting' then return 'not_waiting'; end if;
  perform 1 from public.resources r where r.id = p_resource_id and r.business_id = p_business_id and r.active;
  if not found then return 'invalid'; end if;
  -- derselbe Platz darf nicht gleichzeitig zwei Wartenden angeboten sein
  perform pg_advisory_xact_lock(hashtextextended('booking:' || p_resource_id::text, 0));
  perform 1 from public.waitlist_entries w
   where w.business_id = p_business_id and w.status = 'offered' and w.hold_until > p_now and w.held_resource_id = p_resource_id
     and tstzrange(w.held_starts_at, w.held_ends_at, '[)') && tstzrange(p_starts_at, p_ends_at, '[)');
  if found then return 'held'; end if;

  v_outcome := public.deliver_proactive_message(
    v.business_id, v.conversation_id, v.contact_id, p_now, 'waitlist_offer', p_body, p_template_body, p_template_meta, p_template_cost_eur);
  if v_outcome not in ('sent', 'sent_template') then
    update public.waitlist_entries set status = 'expired',
      note = case when v_outcome = 'opted_out' then 'abgemeldet' else 'Nachrichtenfenster geschlossen' end where id = v.id;
    return v_outcome;
  end if;

  update public.waitlist_entries
     set status = 'offered', offered_at = p_now, hold_until = p_hold_until,
         held_resource_id = p_resource_id, held_starts_at = p_starts_at, held_ends_at = p_ends_at
   where id = v.id;
  -- Nur wenn die Assistentin zuständig ist, wartet das Gespräch direkt auf das „Ja“
  update public.conversations set assistant_state = p_state
   where id = v.conversation_id and business_id = v.business_id and status = 'ai_active';
  insert into public.audit_events (business_id, actor_type, action, entity_type, entity_id, details)
  values (v.business_id, 'system', 'waitlist.offered', 'conversation', v.conversation_id, jsonb_build_object('starts_at', p_starts_at));
  return v_outcome;
end;
$$;
revoke all on function public.offer_waitlist_slot(uuid, uuid, timestamptz, uuid, timestamptz, timestamptz, timestamptz, jsonb, text, text, jsonb, numeric) from public, anon, authenticated;
grant execute on function public.offer_waitlist_slot(uuid, uuid, timestamptz, uuid, timestamptz, timestamptz, timestamptz, jsonb, text, text, jsonb, numeric) to service_role;

/* Aufräumen: abgelaufene Angebote und Einträge, deren Zeitraum vorbei ist; gebuchte Angebote abschließen. */
create function public.expire_waitlist(p_now timestamptz)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_count integer;
  v_more integer;
begin
  -- Angebot angenommen: Es gibt eine bestätigte Buchung der Person auf genau diesem Platz
  update public.waitlist_entries w set status = 'booked'
   where w.status = 'offered'
     and exists (select 1 from public.bookings b
                  where b.business_id = w.business_id and b.contact_id = w.contact_id and b.status = 'confirmed'
                    and b.resource_id = w.held_resource_id and b.starts_at = w.held_starts_at);
  update public.waitlist_entries set status = 'expired', note = 'nicht bestätigt'
   where status = 'offered' and hold_until <= p_now;
  get diagnostics v_count = row_count;
  update public.waitlist_entries set status = 'expired', note = 'Zeitraum vorbei'
   where status = 'waiting' and date_to < (p_now at time zone 'Europe/Berlin')::date;
  get diagnostics v_more = row_count;
  delete from public.waitlist_entries where status in ('expired', 'cancelled', 'booked') and updated_at < p_now - interval '90 days';
  delete from public.waitlist_entries where is_test and created_at < p_now - interval '24 hours';
  return v_count + v_more;
end;
$$;
revoke all on function public.expire_waitlist(timestamptz) from public, anon, authenticated;
grant execute on function public.expire_waitlist(timestamptz) to service_role;

/* Team entfernt einen Eintrag (z. B. telefonisch geklärt). */
create function public.staff_remove_waitlist_entry(p_entry_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.waitlist_entries;
begin
  select * into v from public.waitlist_entries where id = p_entry_id for update;
  if not found or not private.is_member(v.business_id) then
    raise exception 'Eintrag nicht gefunden' using errcode = '42501';
  end if;
  if v.status not in ('waiting', 'offered') then return; end if;
  update public.waitlist_entries set status = 'cancelled', note = 'vom Team entfernt' where id = v.id;
  perform private.audit(v.business_id, 'staff', 'waitlist.removed', 'conversation', v.conversation_id);
end;
$$;
revoke all on function public.staff_remove_waitlist_entry(uuid) from public, anon;
grant execute on function public.staff_remove_waitlist_entry(uuid) to authenticated;
