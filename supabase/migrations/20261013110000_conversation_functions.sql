-- Gesprächsfunktionen
--   * staff_*:  für angemeldete Mitarbeitende (security definer, prüfen Mitgliedschaft selbst)
--   * channel_* / assistant_*: nur Service-Rolle (eingehender Kanal, Assistenz, Jobs);
--     erhalten studio_id aus vertrauenswürdigem Serverkontext und prüfen Zugehörigkeit.

-- ─────────────────────────────────────────────────────────────────────────
-- Hilfsfunktionen
-- ─────────────────────────────────────────────────────────────────────────
create or replace function private.add_system_message(p_studio_id uuid, p_conversation_id uuid, p_body text, p_meta jsonb default '{}'::jsonb)
returns uuid
language sql
security definer
set search_path = ''
as $$
  insert into public.messages (studio_id, conversation_id, role, body, meta)
  values (p_studio_id, p_conversation_id, 'system', p_body, p_meta)
  returning id;
$$;

create or replace function private.audit(
  p_studio_id uuid, p_actor_type text, p_action text, p_entity_type text, p_entity_id uuid, p_details jsonb default '{}'::jsonb
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.audit_events (studio_id, actor_type, actor_user_id, action, entity_type, entity_id, details)
  values (p_studio_id, p_actor_type, (select auth.uid()), p_action, p_entity_type, p_entity_id, p_details);
$$;

-- Lädt ein Gespräch gesperrt und prüft die Mitgliedschaft der aufrufenden Person
create or replace function private.lock_conversation_for_staff(p_conversation_id uuid)
returns public.conversations
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.conversations;
begin
  select * into v from public.conversations where id = p_conversation_id for update;
  if not found or not private.is_member(v.studio_id) then
    raise exception 'Gespräch nicht gefunden' using errcode = '42501';
  end if;
  return v;
end;
$$;

create or replace function private.staff_name(p_studio_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select display_name from public.staff_memberships
  where studio_id = p_studio_id and user_id = (select auth.uid());
$$;

revoke all on all functions in schema private from public, anon, authenticated;
grant execute on function private.has_role(uuid, text[]) to authenticated, service_role;
grant execute on function private.is_member(uuid) to authenticated, service_role;
grant execute on function private.is_admin(uuid) to authenticated, service_role;
-- Kanal-/Assistenzfunktionen (security invoker, Service-Rolle) nutzen diese Helfer
grant execute on function private.add_system_message(uuid, uuid, text, jsonb) to service_role;
grant execute on function private.audit(uuid, text, text, text, uuid, jsonb) to service_role;

-- ─────────────────────────────────────────────────────────────────────────
-- Mitarbeitende
-- ─────────────────────────────────────────────────────────────────────────
create or replace function public.staff_take_over(p_conversation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.conversations;
begin
  v := private.lock_conversation_for_staff(p_conversation_id);
  if v.status = 'team_active' and v.assigned_user_id = (select auth.uid()) then
    return;
  end if;
  -- ai_epoch erhöhen: bereits laufende KI-Antworten werden dadurch verworfen
  update public.conversations
     set status = 'team_active', assigned_user_id = (select auth.uid()), ai_epoch = ai_epoch + 1,
         assistant_state = '{}'::jsonb
   where id = v.id;
  perform private.add_system_message(v.studio_id, v.id, format('Vom Team übernommen (%s)', private.staff_name(v.studio_id)));
  perform private.audit(v.studio_id, 'staff', 'conversation.taken_over', 'conversation', v.id, jsonb_build_object('from', v.status));
end;
$$;

create or replace function public.staff_return_to_ai(p_conversation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.conversations;
begin
  v := private.lock_conversation_for_staff(p_conversation_id);
  if v.status = 'ai_active' then
    return;
  end if;
  update public.conversations
     set status = 'ai_active', assigned_user_id = null, handoff_reason = null, ai_epoch = ai_epoch + 1,
         assistant_state = '{}'::jsonb
   where id = v.id;
  perform private.add_system_message(v.studio_id, v.id, format('An Mia zurückgegeben (%s)', private.staff_name(v.studio_id)));
  perform private.audit(v.studio_id, 'staff', 'conversation.returned_to_ai', 'conversation', v.id, jsonb_build_object('from', v.status));
end;
$$;

create or replace function public.staff_close_conversation(p_conversation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.conversations;
begin
  v := private.lock_conversation_for_staff(p_conversation_id);
  if v.status = 'closed' then
    return;
  end if;
  update public.conversations
     set status = 'closed', assigned_user_id = null, ai_epoch = ai_epoch + 1, assistant_state = '{}'::jsonb
   where id = v.id;
  update public.scheduled_followups
     set status = 'cancelled', status_reason = 'Gespräch abgeschlossen'
   where conversation_id = v.id and status = 'scheduled';
  perform private.add_system_message(v.studio_id, v.id, format('Gespräch abgeschlossen (%s)', private.staff_name(v.studio_id)));
  perform private.audit(v.studio_id, 'staff', 'conversation.closed', 'conversation', v.id, jsonb_build_object('from', v.status));
end;
$$;

-- Antwort aus dem Team: übernimmt das Gespräch automatisch (die Assistenz verstummt)
create or replace function public.staff_send_message(p_conversation_id uuid, p_body text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.conversations;
  v_body text := btrim(p_body);
  v_id uuid;
begin
  if v_body is null or char_length(v_body) = 0 or char_length(v_body) > 2000 then
    raise exception 'Nachricht leer oder zu lang' using errcode = '22023';
  end if;
  v := private.lock_conversation_for_staff(p_conversation_id);
  if v.status <> 'team_active' or v.assigned_user_id is distinct from (select auth.uid()) then
    perform public.staff_take_over(p_conversation_id);
  end if;
  insert into public.messages (studio_id, conversation_id, role, body, author_user_id)
  values (v.studio_id, v.id, 'staff', v_body, (select auth.uid()))
  returning id into v_id;
  update public.conversations set last_message_at = now() where id = v.id;
  insert into public.usage_events (studio_id, kind) values (v.studio_id, 'whatsapp_outbound');
  perform private.audit(v.studio_id, 'staff', 'message.sent', 'conversation', v.id);
  return v_id;
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────
-- Kanal / Assistenz (nur Service-Rolle)
-- ─────────────────────────────────────────────────────────────────────────

-- Eingehende Kundennachricht: dedupliziert, speichert, öffnet abgeschlossene Gespräche wieder.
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

  if v.status = 'closed' then
    update public.conversations c
       set status = 'ai_active', ai_epoch = c.ai_epoch + 1, assistant_state = '{}'::jsonb
     where c.id = v.id
     returning * into v;
    perform private.add_system_message(v.studio_id, v.id, 'Neue Nachricht – Gespräch wieder geöffnet');
  end if;

  insert into public.messages (studio_id, conversation_id, role, body)
  values (p_studio_id, v.id, 'customer', left(p_body, 4000))
  returning id into message_id;
  update public.conversations c set last_message_at = now() where c.id = v.id;
  insert into public.usage_events (studio_id, kind) values (p_studio_id, 'whatsapp_inbound');

  return query select message_id, false, v.status, v.ai_epoch;
end;
$$;

-- Assistenz-Nachricht nur senden, wenn das Gespräch noch von der KI betreut wird
-- und sich seit Beginn der Generierung nicht geändert hat (ai_epoch).
create or replace function public.assistant_append_message(
  p_studio_id uuid, p_conversation_id uuid, p_expected_epoch integer, p_body text, p_meta jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v public.conversations;
  v_id uuid;
begin
  select * into v from public.conversations c
   where c.id = p_conversation_id and c.studio_id = p_studio_id for update;
  if not found then
    raise exception 'Gespräch nicht gefunden' using errcode = 'P0002';
  end if;
  if v.status <> 'ai_active' or v.ai_epoch <> p_expected_epoch then
    return null;
  end if;
  insert into public.messages (studio_id, conversation_id, role, body, meta)
  values (p_studio_id, v.id, 'assistant', p_body, coalesce(p_meta, '{}'::jsonb))
  returning id into v_id;
  update public.conversations c set last_message_at = now() where c.id = v.id;
  insert into public.usage_events (studio_id, kind) values (p_studio_id, 'whatsapp_outbound');
  return v_id;
end;
$$;

-- Gesprächszustand nur bei unveränderter Epoche speichern
create or replace function public.assistant_set_state(
  p_studio_id uuid, p_conversation_id uuid, p_expected_epoch integer, p_state jsonb
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_count int;
begin
  update public.conversations c
     set assistant_state = coalesce(p_state, '{}'::jsonb)
   where c.id = p_conversation_id and c.studio_id = p_studio_id
     and c.status = 'ai_active' and c.ai_epoch = p_expected_epoch;
  get diagnostics v_count = row_count;
  return v_count = 1;
end;
$$;

-- Übergabe an das Team (Werkzeug handoff_to_staff oder Serverregel)
create or replace function public.assistant_handoff(
  p_studio_id uuid, p_conversation_id uuid, p_expected_epoch integer, p_reason text, p_customer_text text
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v public.conversations;
  v_reason text := left(coalesce(nullif(btrim(p_reason), ''), 'Ohne Angabe'), 200);
begin
  select * into v from public.conversations c
   where c.id = p_conversation_id and c.studio_id = p_studio_id for update;
  if not found or v.status <> 'ai_active' or v.ai_epoch <> p_expected_epoch then
    return false;
  end if;
  if p_customer_text is not null then
    insert into public.messages (studio_id, conversation_id, role, body, meta)
    values (p_studio_id, v.id, 'assistant', p_customer_text, '{"kind":"handoff"}'::jsonb);
    insert into public.usage_events (studio_id, kind) values (p_studio_id, 'whatsapp_outbound');
  end if;
  update public.conversations c
     set status = 'team_required', handoff_reason = v_reason, ai_epoch = c.ai_epoch + 1,
         assistant_state = '{}'::jsonb, last_message_at = now()
   where c.id = v.id;
  perform private.add_system_message(p_studio_id, v.id, format('An das Team übergeben: %s', v_reason));
  insert into public.audit_events (studio_id, actor_type, action, entity_type, entity_id, details)
  values (p_studio_id, 'assistant', 'conversation.handoff', 'conversation', v.id, '{}'::jsonb);
  return true;
end;
$$;

-- Widerspruch gegen weitere Nachrichten: Berechtigungen widerrufen, Erinnerungen stornieren.
-- Gibt true zurück, wenn der Widerspruch neu ist (dann wird einmalig bestätigt).
create or replace function public.channel_record_opt_out(
  p_studio_id uuid, p_contact_id uuid, p_conversation_id uuid, p_message_id uuid
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_already boolean;
begin
  perform 1 from public.contacts where id = p_contact_id and studio_id = p_studio_id for update;
  if not found then
    raise exception 'Kontakt nicht gefunden' using errcode = 'P0002';
  end if;
  select exists (
    select 1 from public.communication_permissions
     where studio_id = p_studio_id and contact_id = p_contact_id and kind = 'followup' and status = 'revoked'
  ) and exists (
    select 1 from public.communication_permissions
     where studio_id = p_studio_id and contact_id = p_contact_id and kind = 'marketing' and status = 'revoked'
  ) into v_already;

  insert into public.communication_permissions (studio_id, contact_id, kind, status, source, evidence_message_id)
  values (p_studio_id, p_contact_id, 'followup', 'revoked', 'chat_opt_out', p_message_id),
         (p_studio_id, p_contact_id, 'marketing', 'revoked', 'chat_opt_out', p_message_id)
  on conflict (studio_id, contact_id, kind) do update
     set status = 'revoked', source = 'chat_opt_out', evidence_message_id = excluded.evidence_message_id, updated_by = null;

  update public.scheduled_followups
     set status = 'cancelled', status_reason = 'Abmeldung durch Kontakt'
   where studio_id = p_studio_id and contact_id = p_contact_id and status = 'scheduled';

  if not v_already then
    perform private.add_system_message(p_studio_id, p_conversation_id,
      'Abmeldung gespeichert: keine Erinnerungen oder werblichen Nachrichten.');
    insert into public.audit_events (studio_id, actor_type, action, entity_type, entity_id)
    values (p_studio_id, 'customer', 'permission.opt_out', 'contact', p_contact_id);
  end if;
  return not v_already;
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────
-- Rechte
-- ─────────────────────────────────────────────────────────────────────────
revoke all on function public.staff_take_over(uuid) from public, anon;
revoke all on function public.staff_return_to_ai(uuid) from public, anon;
revoke all on function public.staff_close_conversation(uuid) from public, anon;
revoke all on function public.staff_send_message(uuid, text) from public, anon;
grant execute on function public.staff_take_over(uuid) to authenticated;
grant execute on function public.staff_return_to_ai(uuid) to authenticated;
grant execute on function public.staff_close_conversation(uuid) to authenticated;
grant execute on function public.staff_send_message(uuid, text) to authenticated;

revoke all on function public.channel_record_customer_message(uuid, uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.assistant_append_message(uuid, uuid, integer, text, jsonb) from public, anon, authenticated;
revoke all on function public.assistant_set_state(uuid, uuid, integer, jsonb) from public, anon, authenticated;
revoke all on function public.assistant_handoff(uuid, uuid, integer, text, text) from public, anon, authenticated;
revoke all on function public.channel_record_opt_out(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.channel_record_customer_message(uuid, uuid, text, text, text) to service_role;
grant execute on function public.assistant_append_message(uuid, uuid, integer, text, jsonb) to service_role;
grant execute on function public.assistant_set_state(uuid, uuid, integer, jsonb) to service_role;
grant execute on function public.assistant_handoff(uuid, uuid, integer, text, text) to service_role;
grant execute on function public.channel_record_opt_out(uuid, uuid, uuid, uuid) to service_role;
