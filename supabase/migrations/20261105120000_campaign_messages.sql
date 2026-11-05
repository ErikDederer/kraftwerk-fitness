-- Kampagnen-Nachrichten im Gesprächsverlauf: Absender „Kampagne“, Status „Wartet auf Antwort“,
-- bis der Kontakt antwortet (dann übernimmt die Assistentin).

alter table public.conversations drop constraint conversations_status_check;
alter table public.conversations add constraint conversations_status_check
  check (status in ('ai_active', 'awaiting_reply', 'team_required', 'team_active', 'closed'));

-- Bisherige Kampagnen-Gespräche ohne Antwort: „Wartet auf Antwort“ statt „Abgeschlossen“
update public.conversations c set status = 'awaiting_reply'
 where c.status = 'closed'
   and exists (select 1 from public.messages m where m.conversation_id = c.id and m.meta->>'kind' = 'campaign')
   and not exists (select 1 from public.messages m where m.conversation_id = c.id and m.role = 'customer');

-- Kampagnen-Nachricht im Verlauf festhalten (Service-Rolle; Demo- und Chatwoot-Versand)
create or replace function public.campaign_record_message(
  p_studio_id uuid,
  p_contact_id uuid,
  p_body text,
  p_template text,
  p_simulated boolean,
  p_chatwoot_conversation_id bigint default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v public.conversations;
begin
  perform 1 from public.contacts c where c.id = p_contact_id and c.studio_id = p_studio_id;
  if not found then
    raise exception 'Kontakt nicht gefunden' using errcode = 'P0002';
  end if;

  if p_chatwoot_conversation_id is not null then
    -- Chatwoot legt für die Vorlage ein eigenes Gespräch an; Antworten kommen dort an
    select * into v from public.conversations c
     where c.studio_id = p_studio_id and c.chatwoot_conversation_id = p_chatwoot_conversation_id for update;
    if not found then
      insert into public.conversations (studio_id, contact_id, channel, chatwoot_conversation_id, status)
      values (p_studio_id, p_contact_id, 'whatsapp', p_chatwoot_conversation_id, 'awaiting_reply')
      on conflict (studio_id, chatwoot_conversation_id) where chatwoot_conversation_id is not null do nothing
      returning * into v;
      if v.id is null then
        select * into v from public.conversations c
         where c.studio_id = p_studio_id and c.chatwoot_conversation_id = p_chatwoot_conversation_id for update;
      end if;
    end if;
  else
    select * into v from public.conversations c
     where c.studio_id = p_studio_id and c.contact_id = p_contact_id
     order by c.last_message_at desc limit 1 for update;
    if not found then
      insert into public.conversations (studio_id, contact_id, channel, status)
      values (p_studio_id, p_contact_id, 'whatsapp', 'awaiting_reply')
      returning * into v;
    end if;
  end if;

  -- Beim Team bleibt das Gespräch beim Team; sonst wartet es auf die Antwort
  if v.status in ('ai_active', 'closed') then
    update public.conversations c
       set status = 'awaiting_reply', assigned_user_id = null, handoff_reason = null,
           ai_epoch = c.ai_epoch + 1, assistant_state = '{}'::jsonb
     where c.id = v.id;
  end if;

  -- external_id gesetzt: Die Nachricht ist bereits versendet und landet nicht in der Outbox
  insert into public.messages (studio_id, conversation_id, role, body, meta, delivery_status, external_id)
  values (p_studio_id, v.id, 'assistant', left(p_body, 4000),
          jsonb_build_object('kind', 'campaign', 'template', left(p_template, 80), 'simulated', p_simulated),
          case when v.chatwoot_conversation_id is null then 'local' else 'sent' end,
          'campaign:' || gen_random_uuid()::text);
  update public.conversations c set last_message_at = now() where c.id = v.id;
  return v.id;
end;
$$;
revoke all on function public.campaign_record_message(uuid, uuid, text, text, boolean, bigint) from public, anon, authenticated;
grant execute on function public.campaign_record_message(uuid, uuid, text, text, boolean, bigint) to service_role;

-- Antwort des Kontakts: „Wartet auf Antwort“ → Assistentin übernimmt
create or replace function public.channel_record_customer_message(
  p_studio_id uuid, p_conversation_id uuid, p_body text, p_provider text, p_external_id text
)
returns table (message_id uuid, duplicate boolean, status text, ai_epoch integer)
language plpgsql
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  v public.conversations;
  v_inserted int;
  v_prev text;
begin
  insert into public.inbound_events (studio_id, provider, external_id)
  values (p_studio_id, p_provider, p_external_id)
  on conflict (provider, external_id) do nothing;
  get diagnostics v_inserted = row_count;

  select * into v from public.conversations c
   where c.id = p_conversation_id and c.studio_id = p_studio_id for update;
  if not found then
    raise exception 'Gespräch nicht gefunden' using errcode = 'P0002';
  end if;
  if v_inserted = 0 then
    return query select null::uuid, true, v.status, v.ai_epoch;
    return;
  end if;

  if v.status in ('closed', 'awaiting_reply') then
    v_prev := v.status;
    update public.conversations c
       set status = 'ai_active', ai_epoch = c.ai_epoch + 1, assistant_state = '{}'::jsonb
     where c.id = v.id
     returning * into v;
    if v_prev = 'closed' then
      perform private.add_system_message(v.studio_id, v.id, 'Neue Nachricht – Gespräch wieder geöffnet');
    end if;
  end if;

  insert into public.messages (studio_id, conversation_id, role, body)
  values (p_studio_id, v.id, 'customer', left(p_body, 4000))
  returning id into message_id;
  update public.conversations c set last_message_at = now() where c.id = v.id;
  insert into public.usage_events (studio_id, kind) values (p_studio_id, 'whatsapp_inbound');

  return query select message_id, false, v.status, v.ai_epoch;
end;
$$;

-- Chatwoot „pending“ gibt Kampagnen-Gespräche nicht vorzeitig an die Assistentin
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
  elsif p_chatwoot_status = 'pending' and v.status not in ('ai_active', 'awaiting_reply') then
    update public.conversations c
       set status = 'ai_active', assigned_user_id = null, handoff_reason = null, ai_epoch = c.ai_epoch + 1,
           assistant_state = '{}'::jsonb
     where c.id = v.id;
    perform private.add_system_message(p_studio_id, v.id, 'In der Inbox an die Assistenz zurückgegeben');
    return 'ai_active';
  elsif p_chatwoot_status = 'open' and v.status in ('ai_active', 'awaiting_reply', 'closed') then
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
