-- Buchung von Terminen
-- Überschneidungen verhindert der Exclusion Constraint appointments_no_overlap (Kernschema).
-- Diese Funktion prüft zusätzlich Zugehörigkeit, Vorlauf und Arbeitszeit (Europe/Berlin)
-- und ist über den Idempotenzschlüssel wiederholbar.

create or replace function public.book_appointment(
  p_studio_id uuid,
  p_contact_id uuid,
  p_conversation_id uuid,
  p_trainer_id uuid,
  p_service_id uuid,
  p_starts_at timestamptz,
  p_idempotency_key text,
  p_created_by text
)
returns table (status text, appointment_id uuid)
language plpgsql
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_existing public.appointments;
  v_duration integer;
  v_lead integer;
  v_ends timestamptz;
  v_local_start timestamp;
  v_local_end timestamp;
  v_id uuid;
begin
  if p_created_by not in ('assistant', 'staff') then
    raise exception 'ungültiger Ersteller' using errcode = '22023';
  end if;

  -- Idempotenz: gleicher Schlüssel → gleiche Buchung, keine zweite
  select * into v_existing from public.appointments a
   where a.studio_id = p_studio_id and a.idempotency_key = p_idempotency_key;
  if found then
    if v_existing.trainer_id = p_trainer_id and v_existing.starts_at = p_starts_at and v_existing.contact_id = p_contact_id then
      return query select 'already_booked'::text, v_existing.id;
    else
      return query select 'idempotency_mismatch'::text, null::uuid;
    end if;
    return;
  end if;

  -- Zugehörigkeit aller Beteiligten zum Studio
  select s.duration_minutes into v_duration from public.services s
   where s.id = p_service_id and s.studio_id = p_studio_id and s.active;
  if not found then return query select 'invalid'::text, null::uuid; return; end if;
  perform 1 from public.trainers t where t.id = p_trainer_id and t.studio_id = p_studio_id and t.active;
  if not found then return query select 'invalid'::text, null::uuid; return; end if;
  perform 1 from public.contacts c where c.id = p_contact_id and c.studio_id = p_studio_id and c.anonymized_at is null;
  if not found then return query select 'invalid'::text, null::uuid; return; end if;
  if p_conversation_id is not null then
    perform 1 from public.conversations c where c.id = p_conversation_id and c.studio_id = p_studio_id and c.contact_id = p_contact_id;
    if not found then return query select 'invalid'::text, null::uuid; return; end if;
  end if;

  -- Vorlaufzeit
  select st.booking_lead_minutes into v_lead from public.studios st where st.id = p_studio_id;
  if p_starts_at < now() + make_interval(mins => v_lead) then
    return query select 'too_soon'::text, null::uuid;
    return;
  end if;

  -- Arbeitszeit des Trainers (Berliner Wanduhrzeit, gleicher Kalendertag)
  v_ends := p_starts_at + make_interval(mins => v_duration);
  v_local_start := p_starts_at at time zone 'Europe/Berlin';
  v_local_end := v_ends at time zone 'Europe/Berlin';
  perform 1 from public.trainer_availability ta
   where ta.studio_id = p_studio_id
     and ta.trainer_id = p_trainer_id
     and ta.weekday = extract(isodow from v_local_start)
     and v_local_start::date = v_local_end::date
     and v_local_start::time >= ta.start_time
     and v_local_end::time <= ta.end_time;
  if not found then
    return query select 'outside_hours'::text, null::uuid;
    return;
  end if;

  begin
    insert into public.appointments (
      studio_id, trainer_id, contact_id, service_id, conversation_id,
      starts_at, ends_at, idempotency_key, created_by
    ) values (
      p_studio_id, p_trainer_id, p_contact_id, p_service_id, p_conversation_id,
      p_starts_at, v_ends, p_idempotency_key, p_created_by
    ) returning id into v_id;
  exception
    when exclusion_violation then
      return query select 'conflict'::text, null::uuid;
      return;
    when unique_violation then
      -- paralleler Aufruf mit gleichem Schlüssel
      select a.id into v_id from public.appointments a
       where a.studio_id = p_studio_id and a.idempotency_key = p_idempotency_key;
      return query select 'already_booked'::text, v_id;
      return;
  end;

  insert into public.audit_events (studio_id, actor_type, action, entity_type, entity_id, details)
  values (p_studio_id, p_created_by, 'appointment.booked', 'appointment', v_id,
          jsonb_build_object('trainer_id', p_trainer_id, 'service_id', p_service_id));
  return query select 'booked'::text, v_id;
end;
$$;

revoke all on function public.book_appointment(uuid, uuid, uuid, uuid, uuid, timestamptz, text, text) from public, anon, authenticated;
grant execute on function public.book_appointment(uuid, uuid, uuid, uuid, uuid, timestamptz, text, text) to service_role;

-- Absage durch das Team
create or replace function public.staff_cancel_appointment(p_appointment_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.appointments;
begin
  select * into v from public.appointments where id = p_appointment_id for update;
  if not found or not private.is_member(v.studio_id) then
    raise exception 'Termin nicht gefunden' using errcode = '42501';
  end if;
  if v.status = 'cancelled' then
    return;
  end if;
  update public.appointments set status = 'cancelled', cancelled_at = now() where id = v.id;
  perform private.audit(v.studio_id, 'staff', 'appointment.cancelled', 'appointment', v.id);
end;
$$;

revoke all on function public.staff_cancel_appointment(uuid) from public, anon;
grant execute on function public.staff_cancel_appointment(uuid) to authenticated;
