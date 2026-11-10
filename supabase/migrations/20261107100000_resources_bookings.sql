-- Aufgabe 33: Slot-Modell für alle Branchen.
-- trainers → resources (Mitarbeitende, Tische, Räume, Hebebühnen …), trainer_availability → availability,
-- appointments → bookings. Umbenennen statt neu anlegen: Daten, Fremdschlüssel und RLS bleiben erhalten.
-- Neu: Art und Kapazität je Ressource, Personenzahl je Buchung, Buchung mit Kapazitätsprüfung (book_slot).

alter table public.trainers rename to resources;
alter table public.trainer_availability rename to availability;
alter table public.availability rename column trainer_id to resource_id;
alter table public.appointments rename to bookings;
alter table public.bookings rename column trainer_id to resource_id;

-- Namen von Constraints, Indizes, Triggern und Richtlinien angleichen
do $$
declare r record;
  fix text;
begin
  for r in
    select n.nspname, cl.relname, co.conname from pg_constraint co
    join pg_class cl on cl.oid = co.conrelid join pg_namespace n on n.oid = cl.relnamespace
    where n.nspname = 'public' and (co.conname ~ 'trainer|appointment')
  loop
    fix := replace(replace(replace(replace(r.conname, 'trainer_availability', 'availability'), 'trainers', 'resources'), 'trainer', 'resource'), 'appointments', 'bookings');
    execute format('alter table %I.%I rename constraint %I to %I', r.nspname, r.relname, r.conname, fix);
  end loop;
  for r in
    select n.nspname, cl.relname from pg_class cl join pg_namespace n on n.oid = cl.relnamespace
    where n.nspname = 'public' and cl.relkind = 'i' and cl.relname ~ 'trainer|appointment'
  loop
    fix := replace(replace(replace(replace(r.relname, 'trainer_availability', 'availability'), 'trainers', 'resources'), 'trainer', 'resource'), 'appointments', 'bookings');
    execute format('alter index %I.%I rename to %I', r.nspname, r.relname, fix);
  end loop;
  for r in
    select schemaname, tablename, policyname from pg_policies where schemaname = 'public' and policyname ~ 'trainer|appointment'
  loop
    fix := replace(replace(replace(replace(r.policyname, 'trainer_availability', 'availability'), 'trainers', 'resources'), 'trainer', 'resource'), 'appointments', 'bookings');
    execute format('alter policy %I on %I.%I rename to %I', r.policyname, r.schemaname, r.tablename, fix);
  end loop;
end $$;

-- Ressourcen: Art, Kapazität, geteilt (Kurs: mehrere Buchungen teilen sich die Plätze), Reihenfolge
alter table public.resources
  add column kind text not null default 'staff' check (kind in ('staff', 'table', 'room', 'bay', 'vehicle', 'boat', 'unit')),
  add column capacity integer not null default 1 check (capacity between 1 and 500),
  add column shared boolean not null default false,
  add column sort integer not null default 0;

-- Leistungen: maximale Personenzahl je Buchung (Restaurant: online bis 8); sort = Reihenfolge des Pakets
-- (die erste Leistung ist der Standard, wenn die Kundin keine nennt)
alter table public.services
  add column max_party integer not null default 1 check (max_party between 1 and 500),
  add column sort integer not null default 0;

-- Buchungen: Personenzahl; exclusive = Ressource exklusiv belegt (Termin, Tisch) vs. geteilt (Kursplatz)
alter table public.bookings
  add column party_size integer not null default 1 check (party_size between 1 and 500),
  add column exclusive boolean not null default true;

-- Überschneidungsschutz nur für exklusive Belegung; geteilte Plätze prüft book_slot unter Sperre
do $$
declare c text;
begin
  select conname into c from pg_constraint where conrelid = 'public.bookings'::regclass and contype = 'x';
  if c is not null then execute format('alter table public.bookings drop constraint %I', c); end if;
end $$;
alter table public.bookings add constraint bookings_no_overlap
  exclude using gist (resource_id with =, tstzrange(starts_at, ends_at, '[)') with &&)
  where (status = 'confirmed' and not is_test and exclusive);

-- Funktionsrümpfe auf die neuen Namen umschreiben (wie bei studios → businesses)
do $$
declare r record; a record; def text; can_rename boolean; target text;
begin
  for r in
    select p.oid, n.nspname, p.proname, p.proacl, pg_get_function_identity_arguments(p.oid) as args,
      exists (select 1 from pg_depend d where d.refobjid = p.oid and d.deptype = 'n') as has_deps,
      coalesce(array_to_string(p.proargnames, ','), '') ~ 'trainer|appointment' as named
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private') and p.prokind = 'f'
      and (p.prosrc ~ 'trainer|appointment' or coalesce(array_to_string(p.proargnames, ','), '') ~ 'trainer|appointment')
      and p.proname <> 'book_appointment'
  loop
    def := pg_get_functiondef(r.oid);
    def := regexp_replace(def, '\mtrainer_availability\M', 'availability', 'g');
    def := regexp_replace(def, '\mtrainers\M', 'resources', 'g');
    def := regexp_replace(def, '\mtrainer_id\M', 'resource_id', 'g');
    def := regexp_replace(def, '\mappointments\M', 'bookings', 'g');
    can_rename := r.named and not r.has_deps;
    if can_rename then
      def := regexp_replace(def, '\mp_appointment_id\M', 'p_booking_id', 'g');
      def := regexp_replace(def, '\mp_trainer_id\M', 'p_resource_id', 'g');
      def := regexp_replace(def, '\mappointment_id\M', 'booking_id', 'g');
      execute format('drop function %I.%I(%s)', r.nspname, r.proname, r.args);
    end if;
    execute def;
    if can_rename then
      target := format('%I.%I(%s)', r.nspname, r.proname, r.args);
      execute format('revoke all on function %s from public, anon, authenticated, service_role', target);
      if r.proacl is null then
        execute format('grant execute on function %s to public', target);
      else
        for a in select * from aclexplode(r.proacl) loop
          if a.privilege_type = 'EXECUTE' then
            if a.grantee = 0 then execute format('grant execute on function %s to public', target);
            else execute format('grant execute on function %s to %I', target, (select rolname from pg_roles where oid = a.grantee));
            end if;
          end if;
        end loop;
      end if;
    end if;
  end loop;
end $$;

alter function public.staff_cancel_appointment(uuid) rename to staff_cancel_booking;
alter function public.purge_test_appointments() rename to purge_test_bookings;

-- ─── Buchen eines Zeitfensters (alle Slot-Branchen) ───
-- Exklusiv (Termin bei Fachkraft, Tisch, Hebebühne): Exclusion Constraint + Personenzahl ≤ Kapazität.
-- Geteilt (Kurs): Summe der Personen aller überlappenden Buchungen ≤ Kapazität, geprüft unter Sperre.
-- Idempotenz über (business_id, idempotency_key); Testbuchungen blockieren nichts Echtes.
drop function public.book_appointment(uuid, uuid, uuid, uuid, uuid, timestamptz, text, text);

create or replace function public.book_slot(
  p_business_id uuid,
  p_contact_id uuid,
  p_conversation_id uuid,
  p_resource_id uuid,
  p_service_id uuid,
  p_starts_at timestamptz,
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
  v_duration integer;
  v_max_party integer;
  v_capacity integer;
  v_shared boolean;
  v_lead integer;
  v_ends timestamptz;
  v_local_start timestamp;
  v_local_end timestamp;
  v_is_test boolean;
  v_taken integer;
  v_id uuid;
begin
  if p_created_by not in ('assistant', 'staff') then
    raise exception 'ungültiger Ersteller' using errcode = '22023';
  end if;
  if p_party_size is null or p_party_size < 1 then
    return query select 'invalid'::text, null::uuid; return;
  end if;

  select * into v_existing from public.bookings b
   where b.business_id = p_business_id and b.idempotency_key = p_idempotency_key;
  if found then
    if v_existing.resource_id = p_resource_id and v_existing.starts_at = p_starts_at and v_existing.contact_id = p_contact_id then
      return query select 'already_booked'::text, v_existing.id;
    else
      return query select 'idempotency_mismatch'::text, null::uuid;
    end if;
    return;
  end if;

  select s.duration_minutes, s.max_party into v_duration, v_max_party from public.services s
   where s.id = p_service_id and s.business_id = p_business_id and s.active;
  if not found then return query select 'invalid'::text, null::uuid; return; end if;
  select r.capacity, r.shared into v_capacity, v_shared from public.resources r
   where r.id = p_resource_id and r.business_id = p_business_id and r.active;
  if not found then return query select 'invalid'::text, null::uuid; return; end if;
  select c.is_test into v_is_test from public.contacts c
   where c.id = p_contact_id and c.business_id = p_business_id and c.anonymized_at is null;
  if not found then return query select 'invalid'::text, null::uuid; return; end if;
  if p_conversation_id is not null then
    perform 1 from public.conversations c where c.id = p_conversation_id and c.business_id = p_business_id and c.contact_id = p_contact_id;
    if not found then return query select 'invalid'::text, null::uuid; return; end if;
  end if;
  -- Personenzahl: höchstens so viele, wie die Leistung online erlaubt; exklusiv zusätzlich ≤ Plätze der Ressource
  if p_party_size > v_max_party or (not v_shared and p_party_size > v_capacity) then
    return query select 'too_many'::text, null::uuid; return;
  end if;

  select b.booking_lead_minutes into v_lead from public.businesses b where b.id = p_business_id;
  if p_starts_at < now() + make_interval(mins => v_lead) then
    return query select 'too_soon'::text, null::uuid; return;
  end if;

  v_ends := p_starts_at + make_interval(mins => v_duration);
  v_local_start := p_starts_at at time zone 'Europe/Berlin';
  v_local_end := v_ends at time zone 'Europe/Berlin';
  perform 1 from public.availability av
   where av.business_id = p_business_id and av.resource_id = p_resource_id
     and av.weekday = extract(isodow from v_local_start)
     and v_local_start::date = v_local_end::date
     and v_local_start::time >= av.start_time and v_local_end::time <= av.end_time;
  if not found then return query select 'outside_hours'::text, null::uuid; return; end if;

  perform pg_advisory_xact_lock(hashtextextended('booking:' || p_resource_id::text, 0));

  if v_shared then
    select coalesce(sum(b.party_size), 0) into v_taken from public.bookings b
     where b.resource_id = p_resource_id and b.status = 'confirmed' and not b.is_test
       and tstzrange(b.starts_at, b.ends_at, '[)') && tstzrange(p_starts_at, v_ends, '[)');
    if v_taken + p_party_size > v_capacity then
      return query select 'conflict'::text, null::uuid; return;
    end if;
  elsif v_is_test then
    -- Testbuchungen fallen nicht unter den Constraint – sie dürfen trotzdem keinen echten Termin überlagern
    perform 1 from public.bookings b
     where b.resource_id = p_resource_id and b.status = 'confirmed' and not b.is_test
       and tstzrange(b.starts_at, b.ends_at, '[)') && tstzrange(p_starts_at, v_ends, '[)');
    if found then return query select 'conflict'::text, null::uuid; return; end if;
  end if;

  begin
    insert into public.bookings (
      business_id, resource_id, contact_id, service_id, conversation_id,
      starts_at, ends_at, idempotency_key, created_by, is_test, party_size, exclusive
    ) values (
      p_business_id, p_resource_id, p_contact_id, p_service_id, p_conversation_id,
      p_starts_at, v_ends, p_idempotency_key, p_created_by, v_is_test, p_party_size, not v_shared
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
          'booking', v_id, jsonb_build_object('resource_id', p_resource_id, 'service_id', p_service_id, 'party_size', p_party_size));
  return query select 'booked'::text, v_id;
end;
$$;

revoke all on function public.book_slot(uuid, uuid, uuid, uuid, uuid, timestamptz, integer, text, text) from public, anon, authenticated;
grant execute on function public.book_slot(uuid, uuid, uuid, uuid, uuid, timestamptz, integer, text, text) to service_role;

create index resources_business_sort_idx on public.resources (business_id, active, sort);
create index bookings_resource_time_idx on public.bookings (resource_id, starts_at) where status = 'confirmed';

-- Kontrolle
do $$
declare bad text;
begin
  select string_agg(n.nspname || '.' || p.proname, ', ') into bad
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'private') and p.prokind = 'f'
    and (p.prosrc ~ '\mtrainers\M' or p.prosrc ~ '\mtrainer_id\M' or p.prosrc ~ '\mappointments\M' or p.prosrc ~ '\mtrainer_availability\M');
  if bad is not null then raise exception 'Funktionen verweisen noch auf trainer*/appointments: %', bad; end if;
end $$;
