-- Aufgabe 35: Stay-Modell (Datumsbereich + Einheit) für Hotel, Ferienwohnung, Camping, Vermietung und Verleih.
-- Aufenthalte liegen in derselben Tabelle wie Termine: Der Überschneidungsschutz (Exclusion Constraint
-- über resource_id und Zeitraum) gilt damit unverändert. Übernachtung: Anreise 15 Uhr, Abreise 11 Uhr –
-- so kann am Abreisetag neu belegt werden. Tagesmiete (Fahrzeug, Boot): 8 bis 20 Uhr, auch für einen Tag.

alter table public.bookings
  add column kind text not null default 'slot' check (kind in ('slot', 'stay'));
comment on column public.bookings.kind is 'slot = Termin mit Uhrzeit, stay = Aufenthalt/Miete über Kalendertage';

create index bookings_business_range_idx on public.bookings (business_id, starts_at, ends_at) where status = 'confirmed';

create function public.book_stay(
  p_business_id uuid,
  p_contact_id uuid,
  p_conversation_id uuid,
  p_resource_id uuid,
  p_service_id uuid,
  p_from date,
  p_to date,
  p_party_size integer,
  p_idempotency_key text,
  p_created_by text
)
returns table (status text, booking_id uuid)
language plpgsql
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_existing public.bookings;
  v_capacity integer;
  v_kind text;
  v_day_rental boolean;
  v_is_test boolean;
  v_today date := (now() at time zone 'Europe/Berlin')::date;
  v_starts timestamptz;
  v_ends timestamptz;
  v_id uuid;
begin
  if p_created_by not in ('assistant', 'staff') then
    raise exception 'ungültiger Ersteller' using errcode = '22023';
  end if;
  if p_from is null or p_to is null or p_party_size is null or p_party_size < 1 then
    return query select 'invalid'::text, null::uuid; return;
  end if;

  perform 1 from public.services s where s.id = p_service_id and s.business_id = p_business_id and s.active;
  if not found then return query select 'invalid'::text, null::uuid; return; end if;
  select r.capacity, r.kind into v_capacity, v_kind from public.resources r
   where r.id = p_resource_id and r.business_id = p_business_id and r.active;
  if not found then return query select 'invalid'::text, null::uuid; return; end if;
  select c.is_test into v_is_test from public.contacts c
   where c.id = p_contact_id and c.business_id = p_business_id and c.anonymized_at is null;
  if not found then return query select 'invalid'::text, null::uuid; return; end if;
  if p_conversation_id is not null then
    perform 1 from public.conversations c where c.id = p_conversation_id and c.business_id = p_business_id and c.contact_id = p_contact_id;
    if not found then return query select 'invalid'::text, null::uuid; return; end if;
  end if;

  -- Fahrzeuge und Boote werden tageweise vermietet (auch nur einen Tag), alles andere nächteweise
  v_day_rental := v_kind in ('vehicle', 'boat');
  if (v_day_rental and p_to < p_from) or (not v_day_rental and p_to <= p_from) then
    return query select 'invalid'::text, null::uuid; return;
  end if;
  if p_from < v_today then return query select 'too_soon'::text, null::uuid; return; end if;
  if p_to - p_from > 30 or p_from > v_today + 365 then return query select 'too_long'::text, null::uuid; return; end if;
  if p_party_size > v_capacity then return query select 'too_many'::text, null::uuid; return; end if;

  if v_day_rental then
    v_starts := (p_from + time '08:00') at time zone 'Europe/Berlin';
    v_ends := (p_to + time '20:00') at time zone 'Europe/Berlin';
  else
    v_starts := (p_from + time '15:00') at time zone 'Europe/Berlin';
    v_ends := (p_to + time '11:00') at time zone 'Europe/Berlin';
  end if;

  select * into v_existing from public.bookings b
   where b.business_id = p_business_id and b.idempotency_key = p_idempotency_key;
  if found then
    if v_existing.resource_id = p_resource_id and v_existing.starts_at = v_starts and v_existing.contact_id = p_contact_id then
      return query select 'already_booked'::text, v_existing.id;
    else
      return query select 'idempotency_mismatch'::text, null::uuid;
    end if;
    return;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('booking:' || p_resource_id::text, 0));

  if v_is_test then
    -- Testbuchungen fallen nicht unter den Constraint – sie dürfen trotzdem keinen echten Aufenthalt überlagern
    perform 1 from public.bookings b
     where b.resource_id = p_resource_id and b.status = 'confirmed' and not b.is_test
       and tstzrange(b.starts_at, b.ends_at, '[)') && tstzrange(v_starts, v_ends, '[)');
    if found then return query select 'conflict'::text, null::uuid; return; end if;
  end if;

  begin
    insert into public.bookings (
      business_id, resource_id, contact_id, service_id, conversation_id,
      starts_at, ends_at, idempotency_key, created_by, is_test, party_size, exclusive, kind
    ) values (
      p_business_id, p_resource_id, p_contact_id, p_service_id, p_conversation_id,
      v_starts, v_ends, p_idempotency_key, p_created_by, v_is_test, p_party_size, true, 'stay'
    ) returning id into v_id;
  exception
    when exclusion_violation then
      return query select 'conflict'::text, null::uuid; return;
    when unique_violation then
      select b.id into v_id from public.bookings b where b.business_id = p_business_id and b.idempotency_key = p_idempotency_key;
      return query select 'already_booked'::text, v_id; return;
  end;

  insert into public.audit_events (business_id, actor_type, action, entity_type, entity_id, details)
  values (p_business_id, p_created_by, case when v_is_test then 'booking.test_booked' else 'booking.booked' end,
          'booking', v_id, jsonb_build_object('resource_id', p_resource_id, 'from', p_from, 'to', p_to, 'party_size', p_party_size));
  return query select 'booked'::text, v_id;
end;
$$;

revoke all on function public.book_stay(uuid, uuid, uuid, uuid, uuid, date, date, integer, text, text) from public, anon, authenticated;
grant execute on function public.book_stay(uuid, uuid, uuid, uuid, uuid, date, date, integer, text, text) to service_role;
