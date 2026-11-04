-- Kanäle über Chatwoot (Community Edition)
--   * chatwoot_links:  Zuordnung Studio ↔ Chatwoot-Account (+ Bot, Team, verschlüsselter Bot-Token,
--                      Hash des Webhook-Tokens). Geheimnisse sind für Nutzer nicht lesbar.
--   * Kontakte/Gespräche spiegeln Chatwoot-IDs; Kanal wird gespeichert.
--   * Outbox: Antworten (Assistenz/Team) mit delivery_status; Zustellung durch die App.
--   * outbound_actions: Aktionen in Chatwoot (z. B. Übergabe: Status „open“, Label, Team, Notiz).

-- ─────────────────────────────────────────────────────────────────────────
-- Zuordnung Studio ↔ Chatwoot
-- ─────────────────────────────────────────────────────────────────────────
create table public.chatwoot_links (
  studio_id uuid primary key references public.studios (id) on delete cascade,
  account_id bigint not null unique check (account_id > 0),
  agent_bot_id bigint check (agent_bot_id > 0),
  handoff_team_id bigint check (handoff_team_id > 0),
  handoff_label text not null default 'team-erforderlich' check (handoff_label ~ '^[a-z0-9_-]{1,40}$'),
  -- AES-256-GCM (App-Schlüssel APP_ENCRYPTION_KEY), nie im Klartext
  bot_token_ciphertext text check (char_length(bot_token_ciphertext) <= 1000),
  webhook_secret_ciphertext text check (char_length(webhook_secret_ciphertext) <= 1000),
  -- SHA-256 (hex) des zufälligen Tokens in der Webhook-URL
  webhook_token_hash text not null unique check (webhook_token_hash ~ '^[0-9a-f]{64}$'),
  status text not null default 'active' check (status in ('active', 'disabled')),
  last_event_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger touch_updated_at before update on public.chatwoot_links
  for each row execute function private.touch_updated_at();

alter table public.chatwoot_links enable row level security;
-- Lesen nur Inhaber·in/Admin – und nur unkritische Spalten (Spaltenrechte unten)
create policy chatwoot_links_select on public.chatwoot_links
  for select to authenticated using ((select private.is_admin(studio_id)));
-- Schreiben ausschließlich serverseitig (Service-Rolle) nach Rollenprüfung
revoke all on public.chatwoot_links from anon, authenticated;
grant select (studio_id, account_id, agent_bot_id, handoff_team_id, handoff_label, status, last_event_at, created_at, updated_at)
  on public.chatwoot_links to authenticated;

-- ─────────────────────────────────────────────────────────────────────────
-- Kontakte & Gespräche: Chatwoot-IDs und Kanal
-- ─────────────────────────────────────────────────────────────────────────
alter table public.contacts
  add column chatwoot_contact_id bigint check (chatwoot_contact_id > 0),
  drop constraint contacts_source_check,
  add constraint contacts_source_check check (source in (
    'website', 'instagram_form', 'import', 'whatsapp_link', 'whatsapp', 'instagram', 'facebook', 'web_widget', 'other'
  ));
create unique index contacts_studio_chatwoot_key on public.contacts (studio_id, chatwoot_contact_id)
  where chatwoot_contact_id is not null;

alter table public.conversations
  add column chatwoot_conversation_id bigint check (chatwoot_conversation_id > 0),
  drop constraint conversations_channel_check,
  add constraint conversations_channel_check check (channel in ('whatsapp', 'instagram', 'facebook', 'web', 'email', 'other'));
create unique index conversations_studio_chatwoot_key on public.conversations (studio_id, chatwoot_conversation_id)
  where chatwoot_conversation_id is not null;

alter table public.inbound_events
  drop constraint inbound_events_provider_check,
  add constraint inbound_events_provider_check check (provider in ('whatsapp', 'membership', 'simulator', 'chatwoot'));

-- ─────────────────────────────────────────────────────────────────────────
-- Outbox für Nachrichten
-- ─────────────────────────────────────────────────────────────────────────
alter table public.messages
  add column delivery_status text not null default 'local'
    check (delivery_status in ('local', 'pending', 'sending', 'sent', 'failed')),
  add column external_id text check (char_length(external_id) <= 100),
  add column delivery_attempts smallint not null default 0 check (delivery_attempts between 0 and 20),
  add column delivery_error text check (char_length(delivery_error) <= 300),
  add column delivery_updated_at timestamptz;
create index messages_outbox_idx on public.messages (studio_id, created_at)
  where delivery_status in ('pending', 'sending', 'failed');

-- Antworten in Chatwoot-Gesprächen werden automatisch zur Zustellung vorgemerkt.
create or replace function private.mark_message_for_delivery()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.role in ('assistant', 'staff') and new.delivery_status = 'local' and new.external_id is null then
    if exists (
      select 1 from public.conversations c
       where c.id = new.conversation_id and c.studio_id = new.studio_id and c.chatwoot_conversation_id is not null
    ) then
      new.delivery_status := 'pending';
      new.delivery_updated_at := now();
    end if;
  end if;
  return new;
end;
$$;
create trigger mark_message_for_delivery before insert on public.messages
  for each row execute function private.mark_message_for_delivery();

-- ─────────────────────────────────────────────────────────────────────────
-- Aktionen in Chatwoot (Übergabe an das Team)
-- ─────────────────────────────────────────────────────────────────────────
create table public.outbound_actions (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null references public.studios (id) on delete cascade,
  conversation_id uuid not null,
  kind text not null check (kind in ('handoff')),
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending', 'sending', 'done', 'failed')),
  attempts smallint not null default 0 check (attempts between 0 and 20),
  last_error text check (char_length(last_error) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (studio_id, conversation_id) references public.conversations (studio_id, id) on delete cascade
);
create index outbound_actions_pending_idx on public.outbound_actions (studio_id, created_at)
  where status in ('pending', 'sending', 'failed');
create trigger touch_updated_at before update on public.outbound_actions
  for each row execute function private.touch_updated_at();
create trigger forbid_studio_change before update on public.outbound_actions
  for each row execute function private.forbid_studio_change();

alter table public.outbound_actions enable row level security;
create policy outbound_actions_select on public.outbound_actions
  for select to authenticated using ((select private.is_admin(studio_id)));
revoke all on public.outbound_actions from anon, authenticated;
grant select on public.outbound_actions to authenticated;

-- Übergabe an das Team in einem Chatwoot-Gespräch → Aktion vormerken
create or replace function private.queue_handoff_action()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'team_required' and old.status is distinct from 'team_required'
     and new.chatwoot_conversation_id is not null then
    insert into public.outbound_actions (studio_id, conversation_id, kind, payload)
    values (new.studio_id, new.id, 'handoff', jsonb_build_object('reason', coalesce(new.handoff_reason, '')));
  end if;
  return new;
end;
$$;
create trigger queue_handoff_action after update of status on public.conversations
  for each row execute function private.queue_handoff_action();

-- ─────────────────────────────────────────────────────────────────────────
-- Kanalfunktionen (nur Service-Rolle)
-- ─────────────────────────────────────────────────────────────────────────

-- Kontakt und Gespräch zu einer Chatwoot-Konversation finden oder anlegen (nebenläufig sicher)
create or replace function public.channel_upsert_chatwoot_conversation(
  p_studio_id uuid,
  p_chatwoot_contact_id bigint,
  p_display_name text,
  p_phone text,
  p_chatwoot_conversation_id bigint,
  p_channel text
)
returns table (contact_id uuid, conversation_id uuid, created boolean)
language plpgsql
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_contact uuid;
  v_conv uuid;
  v_created boolean := false;
  v_name text := left(coalesce(nullif(btrim(p_display_name), ''), 'Unbekannt'), 120);
  v_phone text := case when p_phone ~ '^\+[1-9][0-9]{6,14}$' then p_phone else null end;
  v_channel text := case when p_channel in ('whatsapp', 'instagram', 'facebook', 'web', 'email') then p_channel else 'other' end;
  v_source text := case v_channel when 'whatsapp' then 'whatsapp' when 'instagram' then 'instagram'
                    when 'facebook' then 'facebook' when 'web' then 'web_widget' else 'other' end;
begin
  select c.id into v_contact from public.contacts c
   where c.studio_id = p_studio_id and c.chatwoot_contact_id = p_chatwoot_contact_id;
  if v_contact is null and v_phone is not null then
    -- bestehender Kontakt mit gleicher Nummer (z. B. aus Import) wird verknüpft
    update public.contacts c set chatwoot_contact_id = p_chatwoot_contact_id
     where c.studio_id = p_studio_id and c.phone = v_phone and c.chatwoot_contact_id is null
    returning c.id into v_contact;
  end if;
  if v_contact is null then
    insert into public.contacts (studio_id, display_name, phone, source, chatwoot_contact_id)
    values (p_studio_id, v_name, v_phone, v_source, p_chatwoot_contact_id)
    on conflict (studio_id, chatwoot_contact_id) where chatwoot_contact_id is not null
      do update set display_name = public.contacts.display_name
    returning id into v_contact;
  end if;

  select c.id into v_conv from public.conversations c
   where c.studio_id = p_studio_id and c.chatwoot_conversation_id = p_chatwoot_conversation_id;
  if v_conv is null then
    insert into public.conversations (studio_id, contact_id, channel, chatwoot_conversation_id)
    values (p_studio_id, v_contact, v_channel, p_chatwoot_conversation_id)
    on conflict (studio_id, chatwoot_conversation_id) where chatwoot_conversation_id is not null
      do nothing
    returning id into v_conv;
    if v_conv is null then
      select c.id into v_conv from public.conversations c
       where c.studio_id = p_studio_id and c.chatwoot_conversation_id = p_chatwoot_conversation_id;
    else
      v_created := true;
    end if;
  end if;
  return query select v_contact, v_conv, v_created;
end;
$$;

-- Antwort einer Mitarbeiterin/eines Mitarbeiters in Chatwoot spiegeln → Team übernimmt
create or replace function public.channel_record_staff_message(
  p_studio_id uuid, p_conversation_id uuid, p_body text, p_external_id text, p_author_name text
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v public.conversations;
  v_inserted int;
begin
  insert into public.inbound_events (studio_id, provider, external_id)
  values (p_studio_id, 'chatwoot', 'out:' || p_external_id)
  on conflict (provider, external_id) do nothing;
  get diagnostics v_inserted = row_count;
  if v_inserted = 0 then
    return false;
  end if;

  select * into v from public.conversations c
   where c.id = p_conversation_id and c.studio_id = p_studio_id for update;
  if not found then
    raise exception 'Gespräch nicht gefunden' using errcode = 'P0002';
  end if;

  if v.status <> 'team_active' then
    update public.conversations c
       set status = 'team_active', ai_epoch = c.ai_epoch + 1, assistant_state = '{}'::jsonb
     where c.id = v.id;
    perform private.add_system_message(p_studio_id, v.id,
      format('Vom Team in der Inbox übernommen (%s)', left(coalesce(nullif(btrim(p_author_name), ''), 'Team'), 80)));
    insert into public.audit_events (studio_id, actor_type, action, entity_type, entity_id, details)
    values (p_studio_id, 'staff', 'conversation.taken_over', 'conversation', v.id, jsonb_build_object('via', 'chatwoot', 'from', v.status));
  end if;

  insert into public.messages (studio_id, conversation_id, role, body, meta, delivery_status, external_id)
  values (p_studio_id, v.id, 'staff', left(coalesce(nullif(btrim(p_body), ''), '[Anhang]'), 4000),
          jsonb_build_object('author_name', left(coalesce(p_author_name, ''), 80), 'via', 'chatwoot'),
          'sent', p_external_id);
  update public.conversations c set last_message_at = now() where c.id = v.id;
  return true;
end;
$$;

-- Statuswechsel aus Chatwoot übernehmen: resolved → abgeschlossen, pending → Assistenz, open → Team
create or replace function public.channel_apply_chatwoot_status(
  p_studio_id uuid, p_conversation_id uuid, p_chatwoot_status text
)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v public.conversations;
begin
  select * into v from public.conversations c
   where c.id = p_conversation_id and c.studio_id = p_studio_id for update;
  if not found then
    raise exception 'Gespräch nicht gefunden' using errcode = 'P0002';
  end if;

  if p_chatwoot_status = 'resolved' and v.status <> 'closed' then
    update public.conversations c
       set status = 'closed', assigned_user_id = null, ai_epoch = c.ai_epoch + 1, assistant_state = '{}'::jsonb
     where c.id = v.id;
    update public.scheduled_followups
       set status = 'cancelled', status_reason = 'Gespräch abgeschlossen'
     where conversation_id = v.id and status = 'scheduled';
    perform private.add_system_message(p_studio_id, v.id, 'Gespräch in der Inbox abgeschlossen');
    return 'closed';
  elsif p_chatwoot_status = 'pending' and v.status <> 'ai_active' then
    update public.conversations c
       set status = 'ai_active', assigned_user_id = null, handoff_reason = null, ai_epoch = c.ai_epoch + 1,
           assistant_state = '{}'::jsonb
     where c.id = v.id;
    perform private.add_system_message(p_studio_id, v.id, 'In der Inbox an die Assistenz zurückgegeben');
    return 'ai_active';
  elsif p_chatwoot_status = 'open' and v.status in ('ai_active', 'closed') then
    -- Manuell geöffnet (Übergaben der Assistenz stehen bereits auf team_required)
    update public.conversations c
       set status = 'team_active', ai_epoch = c.ai_epoch + 1, assistant_state = '{}'::jsonb
     where c.id = v.id;
    perform private.add_system_message(p_studio_id, v.id, 'In der Inbox vom Team geöffnet – Assistenz pausiert');
    return 'team_active';
  end if;
  return v.status;
end;
$$;

-- Outbox: nächste zuzustellende Nachrichten sperren und markieren (sicher bei parallelen Läufen)
create or replace function public.outbox_claim_messages(p_studio_id uuid, p_limit integer default 20)
returns table (
  message_id uuid, conversation_id uuid, chatwoot_conversation_id bigint, body text, role text, meta jsonb, attempts smallint
)
language plpgsql
security invoker
set search_path = ''
as $$
begin
  return query
  with next as (
    select m.id
      from public.messages m
     where m.studio_id = p_studio_id
       and (
         m.delivery_status = 'pending'
         or (m.delivery_status = 'failed' and m.delivery_attempts < 5
             and m.delivery_updated_at < now() - make_interval(secs => 60 * m.delivery_attempts))
         or (m.delivery_status = 'sending' and m.delivery_updated_at < now() - interval '5 minutes')
       )
     order by m.created_at
     limit greatest(1, least(p_limit, 100))
     for update skip locked
  )
  update public.messages m
     set delivery_status = 'sending', delivery_attempts = m.delivery_attempts + 1, delivery_updated_at = now()
    from next, public.conversations c
   where m.id = next.id and c.id = m.conversation_id and c.studio_id = m.studio_id
  returning m.id, m.conversation_id, c.chatwoot_conversation_id, m.body, m.role, m.meta, m.delivery_attempts;
end;
$$;

create or replace function public.outbox_claim_actions(p_studio_id uuid, p_limit integer default 20)
returns table (action_id uuid, conversation_id uuid, chatwoot_conversation_id bigint, kind text, payload jsonb, attempts smallint)
language plpgsql
security invoker
set search_path = ''
as $$
begin
  return query
  with next as (
    select a.id
      from public.outbound_actions a
     where a.studio_id = p_studio_id
       and (
         a.status = 'pending'
         or (a.status = 'failed' and a.attempts < 5 and a.updated_at < now() - make_interval(secs => 60 * a.attempts))
         or (a.status = 'sending' and a.updated_at < now() - interval '5 minutes')
       )
       -- erst zustellen, wenn alle Nachrichten davor im selben Gespräch draußen sind
       and not exists (
         select 1 from public.messages m
          where m.conversation_id = a.conversation_id and m.studio_id = a.studio_id
            and m.delivery_status in ('pending', 'sending') and m.created_at <= a.created_at
       )
     order by a.created_at
     limit greatest(1, least(p_limit, 100))
     for update skip locked
  )
  update public.outbound_actions a
     set status = 'sending', attempts = a.attempts + 1
    from next, public.conversations c
   where a.id = next.id and c.id = a.conversation_id and c.studio_id = a.studio_id
  returning a.id, a.conversation_id, c.chatwoot_conversation_id, a.kind, a.payload, a.attempts;
end;
$$;

-- Ergebnis einer Zustellung speichern
create or replace function public.outbox_complete_message(
  p_studio_id uuid, p_message_id uuid, p_ok boolean, p_external_id text, p_error text
)
returns void
language sql
security invoker
set search_path = ''
as $$
  update public.messages
     set delivery_status = case when p_ok then 'sent' else 'failed' end,
         external_id = case when p_ok then left(p_external_id, 100) else external_id end,
         delivery_error = case when p_ok then null else left(p_error, 300) end,
         delivery_updated_at = now()
   where id = p_message_id and studio_id = p_studio_id and delivery_status = 'sending';
$$;

create or replace function public.outbox_complete_action(
  p_studio_id uuid, p_action_id uuid, p_ok boolean, p_error text
)
returns void
language sql
security invoker
set search_path = ''
as $$
  update public.outbound_actions
     set status = case when p_ok then 'done' else 'failed' end,
         last_error = case when p_ok then null else left(p_error, 300) end
   where id = p_action_id and studio_id = p_studio_id and status = 'sending';
$$;

revoke all on function public.channel_upsert_chatwoot_conversation(uuid, bigint, text, text, bigint, text) from public, anon, authenticated;
revoke all on function public.channel_record_staff_message(uuid, uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.channel_apply_chatwoot_status(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.outbox_claim_messages(uuid, integer) from public, anon, authenticated;
revoke all on function public.outbox_claim_actions(uuid, integer) from public, anon, authenticated;
revoke all on function public.outbox_complete_message(uuid, uuid, boolean, text, text) from public, anon, authenticated;
revoke all on function public.outbox_complete_action(uuid, uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.channel_upsert_chatwoot_conversation(uuid, bigint, text, text, bigint, text) to service_role;
grant execute on function public.channel_record_staff_message(uuid, uuid, text, text, text) to service_role;
grant execute on function public.channel_apply_chatwoot_status(uuid, uuid, text) to service_role;
grant execute on function public.outbox_claim_messages(uuid, integer) to service_role;
grant execute on function public.outbox_claim_actions(uuid, integer) to service_role;
grant execute on function public.outbox_complete_message(uuid, uuid, boolean, text, text) to service_role;
grant execute on function public.outbox_complete_action(uuid, uuid, boolean, text) to service_role;
grant execute on function private.add_system_message(uuid, uuid, text, jsonb) to service_role;
