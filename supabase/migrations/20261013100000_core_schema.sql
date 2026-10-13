-- Kraftwerk Fitness – Kernschema
-- Grundsätze:
--   * Jede fachliche Tabelle trägt studio_id; Fremdschlüssel innerhalb eines Studios
--     sind zusammengesetzt (studio_id, id), damit keine studioübergreifenden Verweise
--     entstehen können.
--   * RLS auf allen Tabellen. Zugriff ausschließlich über Mitgliedschaft in
--     staff_memberships und deren Rolle – niemals über user_metadata.
--   * Rechte werden explizit vergeben (deny by default). Zustandsänderungen mit
--     Fachlogik laufen über Funktionen mit eigenen Prüfungen (spätere Migrationen).
--   * Zeiten als timestamptz (UTC), Darstellung in Europe/Berlin in der Anwendung.

create extension if not exists btree_gist with schema extensions;

-- ─────────────────────────────────────────────────────────────────────────
-- Privates Schema für Hilfsfunktionen (nicht über die API exponiert)
-- ─────────────────────────────────────────────────────────────────────────
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;

-- Keine automatischen Rechte für neue Objekte im public-Schema
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
alter default privileges in schema private revoke execute on functions from public, anon;

-- ─────────────────────────────────────────────────────────────────────────
-- Tabellen
-- ─────────────────────────────────────────────────────────────────────────
create table public.studios (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  timezone text not null default 'Europe/Berlin' check (timezone = 'Europe/Berlin'),
  assistant_enabled boolean not null default true,
  followup_enabled boolean not null default true,
  -- Version 1: Massenversand ist fest deaktiviert
  marketing_broadcasts_enabled boolean not null default false
    check (marketing_broadcasts_enabled = false),
  booking_lead_minutes integer not null default 120 check (booking_lead_minutes between 0 and 10080),
  -- Aufbewahrung abgeschlossener Gespräche; null = vom Studio noch nicht festgelegt
  retention_days_closed_conversations integer check (retention_days_closed_conversations between 1 and 3650),
  created_at timestamptz not null default now()
);

create table public.staff_memberships (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null references public.studios (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('owner', 'admin', 'staff')),
  display_name text not null check (char_length(display_name) between 1 and 80),
  created_at timestamptz not null default now(),
  unique (studio_id, user_id)
);
create index on public.staff_memberships (user_id);

create table public.contacts (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null references public.studios (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 120),
  -- E.164; in Demo/Tests ausschließlich fiktive Nummern
  phone text check (phone ~ '^\+[1-9][0-9]{6,14}$'),
  source text not null check (source in ('website', 'instagram_form', 'import', 'whatsapp_link')),
  lifecycle text not null default 'lead' check (lifecycle in ('lead', 'member')),
  notes text not null default '' check (char_length(notes) <= 2000),
  anonymized_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (studio_id, id)
);
create unique index contacts_studio_phone_key on public.contacts (studio_id, phone) where phone is not null;

create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null references public.studios (id) on delete cascade,
  contact_id uuid not null,
  channel text not null default 'whatsapp' check (channel in ('whatsapp')),
  status text not null default 'ai_active'
    check (status in ('ai_active', 'team_required', 'team_active', 'closed')),
  -- wird bei jeder Übernahme/Rückgabe erhöht; schützt vor verspäteten KI-Antworten
  ai_epoch integer not null default 0,
  -- serverseitiger Gesprächszustand (angebotene Termine, offene Rückfragen)
  assistant_state jsonb not null default '{}'::jsonb,
  assigned_user_id uuid references auth.users (id) on delete set null,
  handoff_reason text check (char_length(handoff_reason) <= 300),
  last_message_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (studio_id, id),
  foreign key (studio_id, contact_id) references public.contacts (studio_id, id) on delete cascade
);
create index on public.conversations (studio_id, last_message_at desc);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null references public.studios (id) on delete cascade,
  conversation_id uuid not null,
  role text not null check (role in ('customer', 'assistant', 'staff', 'system')),
  body text not null check (char_length(body) between 1 and 4000),
  meta jsonb not null default '{}'::jsonb,
  author_user_id uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (studio_id, conversation_id) references public.conversations (studio_id, id) on delete cascade
);
create index on public.messages (conversation_id, created_at);

create table public.trainers (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null references public.studios (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  color text not null default 'emerald' check (color ~ '^[a-z]{3,12}$'),
  active boolean not null default true,
  unique (studio_id, id)
);

create table public.services (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null references public.studios (id) on delete cascade,
  code text not null check (code in ('probetraining', 'trainingsberatung', 'personal_training')),
  name text not null check (char_length(name) between 1 and 80),
  duration_minutes integer not null check (duration_minutes between 15 and 240),
  active boolean not null default true,
  unique (studio_id, code),
  unique (studio_id, id)
);

create table public.trainer_availability (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null references public.studios (id) on delete cascade,
  trainer_id uuid not null,
  weekday smallint not null check (weekday between 1 and 7), -- ISO: 1 = Montag
  start_time time not null,
  end_time time not null,
  check (end_time > start_time),
  foreign key (studio_id, trainer_id) references public.trainers (studio_id, id) on delete cascade
);
create index on public.trainer_availability (trainer_id, weekday);

create table public.appointments (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null references public.studios (id) on delete cascade,
  trainer_id uuid not null,
  contact_id uuid not null,
  service_id uuid not null,
  conversation_id uuid,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'confirmed' check (status in ('confirmed', 'cancelled')),
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 200),
  created_by text not null check (created_by in ('assistant', 'staff')),
  created_at timestamptz not null default now(),
  cancelled_at timestamptz,
  check (ends_at > starts_at),
  unique (studio_id, idempotency_key),
  foreign key (studio_id, trainer_id) references public.trainers (studio_id, id),
  foreign key (studio_id, contact_id) references public.contacts (studio_id, id) on delete cascade,
  foreign key (studio_id, service_id) references public.services (studio_id, id),
  foreign key (studio_id, conversation_id) references public.conversations (studio_id, id) on delete set null (conversation_id),
  -- Kein Trainer kann zwei bestätigte Termine mit überlappender Zeit haben
  constraint appointments_no_overlap exclude using gist (
    trainer_id with =,
    tstzrange(starts_at, ends_at, '[)') with &&
  ) where (status = 'confirmed')
);
create index on public.appointments (studio_id, starts_at);
create index on public.appointments (contact_id);

create table public.membership_flows (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null references public.studios (id) on delete cascade,
  contact_id uuid not null,
  conversation_id uuid,
  status text not null default 'not_sent' check (status in ('not_sent', 'sent', 'completed', 'unknown')),
  plan_code text check (char_length(plan_code) <= 40),
  -- nicht erratbares Token für die (Demo-)Anmeldeseite
  token text not null unique default encode(extensions.gen_random_bytes(24), 'hex'),
  link_sent_at timestamptz,
  opened_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (studio_id, contact_id),
  foreign key (studio_id, contact_id) references public.contacts (studio_id, id) on delete cascade,
  foreign key (studio_id, conversation_id) references public.conversations (studio_id, id) on delete set null (conversation_id)
);

create table public.communication_permissions (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null references public.studios (id) on delete cascade,
  contact_id uuid not null,
  -- followup  = einmalige Erinnerung nach ausdrücklicher Zustimmung im Chat
  -- marketing = werbliche Nachrichten (Version 1: nicht genutzt, standardmäßig aus)
  kind text not null check (kind in ('followup', 'marketing')),
  status text not null check (status in ('granted', 'revoked')),
  source text not null check (source in ('chat_consent', 'chat_opt_out', 'staff')),
  evidence_message_id uuid references public.messages (id) on delete set null,
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (studio_id, contact_id, kind),
  foreign key (studio_id, contact_id) references public.contacts (studio_id, id) on delete cascade
);

create table public.scheduled_followups (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null references public.studios (id) on delete cascade,
  contact_id uuid not null,
  conversation_id uuid not null,
  kind text not null check (kind in ('membership_reminder')),
  due_at timestamptz not null,
  status text not null default 'scheduled' check (status in ('scheduled', 'sent', 'cancelled', 'skipped')),
  status_reason text check (char_length(status_reason) <= 200),
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- höchstens eine Erinnerung je Kontakt und Art – auch über Neustarts hinweg
  unique (studio_id, contact_id, kind),
  foreign key (studio_id, contact_id) references public.contacts (studio_id, id) on delete cascade,
  foreign key (studio_id, conversation_id) references public.conversations (studio_id, id) on delete cascade
);
create index on public.scheduled_followups (status, due_at);

create table public.knowledge_items (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null references public.studios (id) on delete cascade,
  key text not null check (key in (
    'opening_hours', 'address', 'services', 'pricing', 'booking_rules', 'what_to_bring', 'handoff_rules'
  )),
  title text not null check (char_length(title) between 1 and 80),
  content text not null check (char_length(content) <= 4000),
  sort integer not null default 0,
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (studio_id, key)
);

create table public.audit_events (
  id bigint generated always as identity primary key,
  studio_id uuid not null references public.studios (id) on delete cascade,
  actor_type text not null check (actor_type in ('staff', 'assistant', 'system', 'customer')),
  actor_user_id uuid references auth.users (id) on delete set null,
  action text not null check (char_length(action) between 1 and 80),
  entity_type text check (char_length(entity_type) <= 40),
  entity_id uuid,
  -- nur Metadaten, keine Nachrichtentexte oder Telefonnummern
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index on public.audit_events (studio_id, created_at desc);

-- Deduplizierung eingehender Webhook-/Provider-Ereignisse (Schutz vor Wiederholung)
create table public.inbound_events (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid references public.studios (id) on delete cascade,
  provider text not null check (provider in ('whatsapp', 'membership', 'simulator')),
  external_id text not null check (char_length(external_id) between 1 and 200),
  received_at timestamptz not null default now(),
  unique (provider, external_id)
);

-- Nutzungszähler für Kostenschätzungen (keine Inhalte)
create table public.usage_events (
  id bigint generated always as identity primary key,
  studio_id uuid not null references public.studios (id) on delete cascade,
  kind text not null check (kind in ('model_call', 'whatsapp_outbound', 'whatsapp_inbound')),
  units integer not null default 1 check (units >= 0),
  created_at timestamptz not null default now()
);
create index on public.usage_events (studio_id, created_at desc);

-- ─────────────────────────────────────────────────────────────────────────
-- Hilfsfunktionen (security definer, fester search_path)
-- ─────────────────────────────────────────────────────────────────────────
create or replace function private.has_role(p_studio_id uuid, p_roles text[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.staff_memberships m
    where m.studio_id = p_studio_id
      and m.user_id = (select auth.uid())
      and m.role = any (p_roles)
  );
$$;

create or replace function private.is_member(p_studio_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_role(p_studio_id, array['owner', 'admin', 'staff']);
$$;

create or replace function private.is_admin(p_studio_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_role(p_studio_id, array['owner', 'admin']);
$$;

revoke all on function private.has_role(uuid, text[]) from public, anon;
revoke all on function private.is_member(uuid) from public, anon;
revoke all on function private.is_admin(uuid) from public, anon;
grant execute on function private.has_role(uuid, text[]) to authenticated, service_role;
grant execute on function private.is_member(uuid) to authenticated, service_role;
grant execute on function private.is_admin(uuid) to authenticated, service_role;

-- studio_id und Primärschlüssel dürfen nach dem Anlegen nicht mehr geändert werden
create or replace function private.forbid_studio_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.studio_id is distinct from old.studio_id then
    raise exception 'studio_id ist unveränderlich' using errcode = '42501';
  end if;
  if new.id is distinct from old.id then
    raise exception 'id ist unveränderlich' using errcode = '42501';
  end if;
  return new;
end;
$$;

create or replace function private.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array[
    'staff_memberships', 'contacts', 'conversations', 'messages', 'trainers', 'services',
    'trainer_availability', 'appointments', 'membership_flows', 'communication_permissions',
    'scheduled_followups', 'knowledge_items', 'audit_events', 'usage_events'
  ] loop
    execute format(
      'create trigger forbid_studio_change before update on public.%I
         for each row execute function private.forbid_studio_change()', t);
  end loop;
  foreach t in array array[
    'contacts', 'membership_flows', 'communication_permissions', 'scheduled_followups', 'knowledge_items'
  ] loop
    execute format(
      'create trigger touch_updated_at before update on public.%I
         for each row execute function private.touch_updated_at()', t);
  end loop;
end;
$$;

-- Mitgliedschaften: Rolle und Nutzer sind unveränderlich (Änderung nur durch Löschen/Neuanlage
-- über die Service-Rolle), damit keine Selbst-Hochstufung möglich ist.
create or replace function private.forbid_membership_escalation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.user_id is distinct from old.user_id or new.role is distinct from old.role then
    if current_user not in ('postgres', 'service_role', 'supabase_admin') then
      raise exception 'Rolle und Nutzer einer Mitgliedschaft sind unveränderlich' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;
create trigger forbid_membership_escalation before update on public.staff_memberships
  for each row execute function private.forbid_membership_escalation();

-- ─────────────────────────────────────────────────────────────────────────
-- Row Level Security
-- ─────────────────────────────────────────────────────────────────────────
alter table public.studios enable row level security;
alter table public.staff_memberships enable row level security;
alter table public.contacts enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.trainers enable row level security;
alter table public.services enable row level security;
alter table public.trainer_availability enable row level security;
alter table public.appointments enable row level security;
alter table public.membership_flows enable row level security;
alter table public.communication_permissions enable row level security;
alter table public.scheduled_followups enable row level security;
alter table public.knowledge_items enable row level security;
alter table public.audit_events enable row level security;
alter table public.inbound_events enable row level security;
alter table public.usage_events enable row level security;

-- Studios: Mitglieder lesen, Inhaber/Admin ändern Einstellungen
create policy studios_select on public.studios
  for select to authenticated using ((select private.is_member(id)));
create policy studios_update on public.studios
  for update to authenticated
  using ((select private.is_admin(id)))
  with check ((select private.is_admin(id)));

-- Mitgliedschaften: eigene Zeile oder (Inhaber/Admin) Team des Studios lesen.
-- Keine insert/update/delete-Policies → für Nutzer nicht änderbar.
create policy staff_memberships_select on public.staff_memberships
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin(studio_id)));

-- Studiobezogene Lesezugriffe für alle Mitglieder
create policy contacts_select on public.contacts
  for select to authenticated using ((select private.is_member(studio_id)));
create policy contacts_update on public.contacts
  for update to authenticated
  using ((select private.is_member(studio_id)))
  with check ((select private.is_member(studio_id)));

create policy conversations_select on public.conversations
  for select to authenticated using ((select private.is_member(studio_id)));

create policy messages_select on public.messages
  for select to authenticated using ((select private.is_member(studio_id)));

create policy trainers_select on public.trainers
  for select to authenticated using ((select private.is_member(studio_id)));

create policy services_select on public.services
  for select to authenticated using ((select private.is_member(studio_id)));

create policy trainer_availability_select on public.trainer_availability
  for select to authenticated using ((select private.is_member(studio_id)));

create policy appointments_select on public.appointments
  for select to authenticated using ((select private.is_member(studio_id)));

create policy membership_flows_select on public.membership_flows
  for select to authenticated using ((select private.is_member(studio_id)));

create policy communication_permissions_select on public.communication_permissions
  for select to authenticated using ((select private.is_member(studio_id)));

create policy scheduled_followups_select on public.scheduled_followups
  for select to authenticated using ((select private.is_member(studio_id)));

create policy knowledge_items_select on public.knowledge_items
  for select to authenticated using ((select private.is_member(studio_id)));
create policy knowledge_items_update on public.knowledge_items
  for update to authenticated
  using ((select private.is_admin(studio_id)))
  with check ((select private.is_admin(studio_id)));

-- Audit: nur Inhaber/Admin
create policy audit_events_select on public.audit_events
  for select to authenticated using ((select private.is_admin(studio_id)));

create policy usage_events_select on public.usage_events
  for select to authenticated using ((select private.is_member(studio_id)));

-- inbound_events: keine Policies → nur Service-Rolle

-- ─────────────────────────────────────────────────────────────────────────
-- Tabellenrechte (zusätzlich zu RLS, deny by default)
-- ─────────────────────────────────────────────────────────────────────────
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;

grant select on
  public.studios, public.staff_memberships, public.contacts, public.conversations, public.messages,
  public.trainers, public.services, public.trainer_availability, public.appointments,
  public.membership_flows, public.communication_permissions, public.scheduled_followups,
  public.knowledge_items, public.audit_events, public.usage_events
to authenticated;

-- Spaltengenaue Änderungsrechte
grant update (assistant_enabled, followup_enabled, booking_lead_minutes, retention_days_closed_conversations)
  on public.studios to authenticated;
grant update (display_name, notes) on public.contacts to authenticated;
grant update (title, content, updated_by) on public.knowledge_items to authenticated;
