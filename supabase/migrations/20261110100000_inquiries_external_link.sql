-- Aufgabe 34: Lead-Modus (Anfragen statt Kalender) und externer Buchungslink.
-- Anfragen entstehen im Chat (Werkzeug create_inquiry) und werden vom Team abgearbeitet.
-- Betriebe mit eigener Buchungssoftware hinterlegen einen Link – die Assistentin verschickt ihn, statt selbst zu buchen.

-- ─── Externer Buchungslink ───
alter table public.businesses
  add column external_booking_url text
    check (external_booking_url is null
           or (external_booking_url ~ '^https://[^[:space:]]+$' and char_length(external_booking_url) between 12 and 300));
comment on column public.businesses.external_booking_url is
  'Buchungslink der eigenen Software (https). Gesetzt: Assistentin sendet den Link und bucht nicht selbst.';
grant select (external_booking_url), update (external_booking_url) on public.businesses to authenticated;

-- ─── Anfragen ───
create table public.inquiries (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  contact_id uuid not null references public.contacts (id) on delete cascade,
  conversation_id uuid references public.conversations (id) on delete set null,
  -- Angaben laut lead_fields des Branchenpakets (key → Text); serverseitig validiert
  fields jsonb not null default '{}'::jsonb
    check (jsonb_typeof(fields) = 'object' and pg_column_size(fields) <= 8192),
  status text not null default 'new' check (status in ('new', 'in_progress', 'done')),
  is_test boolean not null default false,
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, idempotency_key)
);
comment on table public.inquiries is 'Anfragen aus dem Chat (Lead-Modus): Angaben der Kundin, vom Team abzuarbeiten.';

create index inquiries_business_list_idx on public.inquiries (business_id, created_at desc, id desc);
create index inquiries_business_open_idx on public.inquiries (business_id, created_at desc) where status <> 'done' and not is_test;
create index inquiries_contact_idx on public.inquiries (contact_id);
create index inquiries_conversation_idx on public.inquiries (conversation_id) where conversation_id is not null;

create trigger touch_updated_at before update on public.inquiries
  for each row execute function private.touch_updated_at();

alter table public.inquiries enable row level security;
-- Lesen: Team des Betriebs. Schreiben nur über RPCs (create_inquiry: Service-Rolle, staff_set_inquiry_status: Team).
create policy inquiries_select on public.inquiries for select to authenticated
  using (business_id in (select private.member_business_ids()));
revoke all on public.inquiries from anon, authenticated;
grant select on public.inquiries to authenticated;

-- Anfrage anlegen (nur Server). Idempotent über (business_id, idempotency_key);
-- höchstens 3 Anfragen je Gespräch und Tag – schützt vor Schleifen und Missbrauch.
create function public.create_inquiry(
  p_business_id uuid,
  p_contact_id uuid,
  p_conversation_id uuid,
  p_fields jsonb,
  p_idempotency_key text
)
returns table (status text, inquiry_id uuid)
language plpgsql
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_is_test boolean;
  v_id uuid;
  v_recent integer;
begin
  if p_fields is null or jsonb_typeof(p_fields) <> 'object' or p_fields = '{}'::jsonb then
    return query select 'invalid'::text, null::uuid; return;
  end if;

  select i.id into v_id from public.inquiries i
   where i.business_id = p_business_id and i.idempotency_key = p_idempotency_key;
  if found then return query select 'already_created'::text, v_id; return; end if;

  select c.is_test into v_is_test from public.contacts c
   where c.id = p_contact_id and c.business_id = p_business_id and c.anonymized_at is null;
  if not found then return query select 'invalid'::text, null::uuid; return; end if;
  if p_conversation_id is not null then
    perform 1 from public.conversations c
     where c.id = p_conversation_id and c.business_id = p_business_id and c.contact_id = p_contact_id;
    if not found then return query select 'invalid'::text, null::uuid; return; end if;
    select count(*) into v_recent from public.inquiries i
     where i.conversation_id = p_conversation_id and i.created_at > now() - interval '24 hours';
    if v_recent >= 3 then return query select 'too_many'::text, null::uuid; return; end if;
  end if;

  begin
    insert into public.inquiries (business_id, contact_id, conversation_id, fields, is_test, idempotency_key)
    values (p_business_id, p_contact_id, p_conversation_id, p_fields, v_is_test, p_idempotency_key)
    returning id into v_id;
  exception when unique_violation then
    select i.id into v_id from public.inquiries i
     where i.business_id = p_business_id and i.idempotency_key = p_idempotency_key;
    return query select 'already_created'::text, v_id; return;
  end;

  -- Audit ohne Inhalte (nur welche Felder ausgefüllt wurden)
  insert into public.audit_events (business_id, actor_type, action, entity_type, entity_id, details)
  values (p_business_id, 'assistant', case when v_is_test then 'inquiry.test_created' else 'inquiry.created' end,
          'inquiry', v_id, jsonb_build_object('fields', (select coalesce(jsonb_agg(k), '[]'::jsonb) from jsonb_object_keys(p_fields) k)));
  return query select 'created'::text, v_id;
end;
$$;
revoke all on function public.create_inquiry(uuid, uuid, uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.create_inquiry(uuid, uuid, uuid, jsonb, text) to service_role;

-- Status durch das Team (Neu → In Arbeit → Erledigt, auch zurück)
create function public.staff_set_inquiry_status(p_inquiry_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.inquiries;
begin
  if p_status not in ('new', 'in_progress', 'done') then
    raise exception 'ungültiger Status' using errcode = '22023';
  end if;
  select * into v from public.inquiries where id = p_inquiry_id for update;
  if not found or not private.is_member(v.business_id) then
    raise exception 'Anfrage nicht gefunden' using errcode = '42501';
  end if;
  if v.status = p_status then return; end if;
  update public.inquiries set status = p_status where id = v.id;
  perform private.audit(v.business_id, 'staff', 'inquiry.status_changed', 'inquiry', v.id,
                        jsonb_build_object('from', v.status, 'to', p_status));
end;
$$;
revoke all on function public.staff_set_inquiry_status(uuid, text) from public, anon;
grant execute on function public.staff_set_inquiry_status(uuid, text) to authenticated;

-- Zähler für „Start“ und Navigation (eine Abfrage, Berechtigung einmal geprüft)
create function public.inquiry_counts(p_business_id uuid, p_since7 timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' and not private.is_member(p_business_id) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'open', (select count(*) from public.inquiries where business_id = p_business_id and status = 'new' and not is_test),
    'in_progress', (select count(*) from public.inquiries where business_id = p_business_id and status = 'in_progress' and not is_test),
    'created_7', (select count(*) from public.inquiries where business_id = p_business_id and not is_test and created_at >= p_since7)
  );
end;
$$;
revoke all on function public.inquiry_counts(uuid, timestamptz) from public, anon;
grant execute on function public.inquiry_counts(uuid, timestamptz) to authenticated, service_role;

-- Testanfragen aus dem Testchat nach 24 Stunden entfernen (wie Testbuchungen)
create function public.purge_test_inquiries()
returns integer
language sql
set search_path = ''
as $$
  with d as (
    delete from public.inquiries where is_test and created_at < now() - interval '24 hours' returning 1
  ) select count(*)::integer from d;
$$;
revoke all on function public.purge_test_inquiries() from public, anon, authenticated;
grant execute on function public.purge_test_inquiries() to service_role;

-- ─── Datenschutz: Export, Anonymisierung, Aufbewahrung ───
create or replace function public.staff_export_contact(p_contact_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.contacts;
  v_result jsonb;
begin
  select * into v from public.contacts where id = p_contact_id;
  if not found or not private.is_admin(v.business_id) then
    raise exception 'nicht gefunden' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'exported_at', now(),
    'contact', jsonb_build_object(
      'id', v.id, 'display_name', v.display_name, 'phone', v.phone, 'source', v.source,
      'lifecycle', v.lifecycle, 'notes', v.notes, 'created_at', v.created_at, 'anonymized_at', v.anonymized_at),
    'conversations', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'status', c.status, 'created_at', c.created_at,
        'messages', coalesce((
          select jsonb_agg(jsonb_build_object('role', m.role, 'body', m.body, 'created_at', m.created_at) order by m.created_at)
          from public.messages m where m.conversation_id = c.id), '[]'::jsonb)))
      from public.conversations c where c.contact_id = v.id), '[]'::jsonb),
    'bookings', coalesce((
      select jsonb_agg(jsonb_build_object('starts_at', a.starts_at, 'ends_at', a.ends_at, 'status', a.status,
        'service', s.name, 'resource', t.name, 'party_size', a.party_size) order by a.starts_at)
      from public.bookings a
      join public.services s on s.id = a.service_id
      join public.resources t on t.id = a.resource_id
      where a.contact_id = v.id), '[]'::jsonb),
    'inquiries', coalesce((
      select jsonb_agg(jsonb_build_object('created_at', i.created_at, 'status', i.status, 'fields', i.fields) order by i.created_at)
      from public.inquiries i where i.contact_id = v.id), '[]'::jsonb),
    'membership', (
      select jsonb_build_object('status', f.status, 'plan', f.plan_code, 'link_sent_at', f.link_sent_at,
        'opened_at', f.opened_at, 'completed_at', f.completed_at)
      from public.membership_flows f where f.contact_id = v.id),
    'communication_permissions', coalesce((
      select jsonb_agg(jsonb_build_object('kind', p.kind, 'status', p.status, 'source', p.source, 'updated_at', p.updated_at))
      from public.communication_permissions p where p.contact_id = v.id), '[]'::jsonb),
    'scheduled_followups', coalesce((
      select jsonb_agg(jsonb_build_object('kind', f.kind, 'status', f.status, 'due_at', f.due_at, 'sent_at', f.sent_at))
      from public.scheduled_followups f where f.contact_id = v.id), '[]'::jsonb)
  ) into v_result;
  perform private.audit(v.business_id, 'staff', 'contact.exported', 'contact', v.id);
  return v_result;
end;
$$;

create or replace function public.staff_anonymize_contact(p_contact_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.contacts;
begin
  select * into v from public.contacts where id = p_contact_id for update;
  if not found or not private.is_admin(v.business_id) then
    raise exception 'nicht gefunden' using errcode = '42501';
  end if;
  if v.anonymized_at is not null then
    return;
  end if;
  update public.contacts
     set display_name = 'Gelöschter Kontakt', phone = null, notes = '', anonymized_at = now()
   where id = v.id;
  update public.messages m
     set body = '[gelöscht]', meta = '{}'::jsonb, author_user_id = null
    from public.conversations c
   where c.id = m.conversation_id and c.contact_id = v.id;
  update public.conversations
     set status = 'closed', assistant_state = '{}'::jsonb, handoff_reason = null, ai_epoch = ai_epoch + 1
   where contact_id = v.id;
  update public.bookings
     set status = 'cancelled', cancelled_at = now()
   where contact_id = v.id and status = 'confirmed' and starts_at > now();
  -- Anfragen enthalten Namen, Kontaktdaten und Freitext → Inhalte entfernen, Anfrage abschließen
  update public.inquiries
     set fields = '{}'::jsonb, status = 'done'
   where contact_id = v.id;
  update public.scheduled_followups
     set status = 'cancelled', status_reason = 'Kontakt gelöscht'
   where contact_id = v.id and status = 'scheduled';
  -- Anmeldelink unbrauchbar machen
  update public.membership_flows
     set token = encode(extensions.gen_random_bytes(24), 'hex')
   where contact_id = v.id;
  delete from public.communication_permissions where contact_id = v.id;
  perform private.audit(v.business_id, 'staff', 'contact.anonymized', 'contact', v.id);
end;
$$;

-- Aufbewahrung: Inhalte erledigter Anfragen nach derselben Frist wie abgeschlossene Gespräche entfernen
create or replace function public.apply_retention(p_business_id uuid, p_now timestamptz)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_days integer;
  v_count integer;
  v_inquiries integer;
begin
  select retention_days_closed_conversations into v_days from public.businesses where id = p_business_id;
  if v_days is null then
    return 0;
  end if;
  update public.messages m
     set body = '[nach Aufbewahrungsfrist gelöscht]', meta = '{}'::jsonb
    from public.conversations c
   where c.id = m.conversation_id
     and c.business_id = p_business_id
     and c.status = 'closed'
     and c.last_message_at < p_now - make_interval(days => v_days)
     and m.body not in ('[nach Aufbewahrungsfrist gelöscht]', '[gelöscht]');
  get diagnostics v_count = row_count;
  update public.inquiries
     set fields = '{}'::jsonb
   where business_id = p_business_id and status = 'done'
     and updated_at < p_now - make_interval(days => v_days)
     and fields <> '{}'::jsonb;
  get diagnostics v_inquiries = row_count;
  if v_count > 0 or v_inquiries > 0 then
    insert into public.audit_events (business_id, actor_type, action, details)
    values (p_business_id, 'system', 'retention.applied', jsonb_build_object('messages', v_count, 'inquiries', v_inquiries, 'days', v_days));
  end if;
  return v_count + v_inquiries;
end;
$$;
