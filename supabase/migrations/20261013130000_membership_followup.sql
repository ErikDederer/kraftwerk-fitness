-- Mitgliedschafts-Anmeldung und genau eine Erinnerung
-- Grundsätze:
--   * Ein gesendeter oder geöffneter Link bedeutet KEINEN Abschluss.
--   * Abschluss nur über ein (dedupliziertes) Anbieter-Ereignis oder ausdrückliche Bestätigung durch das Team.
--   * Erinnerung: höchstens eine je Kontakt (Unique-Constraint), nur mit Einwilligung, ohne Widerspruch,
--     bei bekanntem Status „Link gesendet“ und passendem Gesprächsstatus. Alles wird unmittelbar vor dem
--     Versand unter Zeilensperre erneut geprüft.

-- ─────────────────────────────────────────────────────────────────────────
-- Abschluss (gemeinsame Logik)
-- ─────────────────────────────────────────────────────────────────────────
create or replace function private.complete_membership(p_flow_id uuid, p_actor text, p_note text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.membership_flows;
begin
  select * into v from public.membership_flows where id = p_flow_id for update;
  if not found then return false; end if;
  if v.status = 'completed' then return false; end if;

  update public.membership_flows set status = 'completed', completed_at = now() where id = v.id;
  update public.contacts set lifecycle = 'member' where id = v.contact_id and studio_id = v.studio_id;
  update public.scheduled_followups
     set status = 'cancelled', status_reason = 'Anmeldung abgeschlossen'
   where studio_id = v.studio_id and contact_id = v.contact_id and status = 'scheduled';
  if v.conversation_id is not null then
    perform private.add_system_message(v.studio_id, v.conversation_id, p_note);
  end if;
  insert into public.audit_events (studio_id, actor_type, actor_user_id, action, entity_type, entity_id, details)
  values (v.studio_id, p_actor, (select auth.uid()), 'membership.completed', 'membership_flow', v.id, '{}'::jsonb);
  return true;
end;
$$;
revoke all on function private.complete_membership(uuid, text, text) from public, anon, authenticated;
grant execute on function private.complete_membership(uuid, text, text) to service_role;

-- ─────────────────────────────────────────────────────────────────────────
-- Link senden (Werkzeug get_membership_link; nur Service-Rolle)
-- ─────────────────────────────────────────────────────────────────────────
create or replace function public.channel_prepare_membership_link(
  p_studio_id uuid, p_contact_id uuid, p_conversation_id uuid
)
returns table (status text, token text)
language plpgsql
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  v public.membership_flows;
begin
  perform 1 from public.conversations c
   where c.id = p_conversation_id and c.studio_id = p_studio_id and c.contact_id = p_contact_id;
  if not found then
    raise exception 'Gespräch nicht gefunden' using errcode = 'P0002';
  end if;

  insert into public.membership_flows (studio_id, contact_id, conversation_id)
  values (p_studio_id, p_contact_id, p_conversation_id)
  on conflict (studio_id, contact_id) do nothing;

  select * into v from public.membership_flows f
   where f.studio_id = p_studio_id and f.contact_id = p_contact_id for update;
  if v.status = 'completed' then
    return query select 'already_member'::text, null::text;
    return;
  end if;
  -- „unbekannt“ bleibt unbekannt (keine stillschweigende Annahme); sonst „gesendet“
  update public.membership_flows f
     set status = case when f.status = 'unknown' then 'unknown' else 'sent' end,
         link_sent_at = now(), conversation_id = p_conversation_id
   where f.id = v.id
   returning * into v;
  insert into public.audit_events (studio_id, actor_type, action, entity_type, entity_id)
  values (p_studio_id, 'assistant', 'membership.link_sent', 'membership_flow', v.id);
  return query select v.status, v.token;
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────
-- Anbieter-/Demo-Ereignisse (dedupliziert über inbound_events)
-- ─────────────────────────────────────────────────────────────────────────
create or replace function public.membership_record_event(p_token text, p_event text, p_external_id text)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v public.membership_flows;
  v_inserted int;
begin
  if p_event not in ('opened', 'completed', 'unknown') then
    raise exception 'ungültiges Ereignis' using errcode = '22023';
  end if;
  select * into v from public.membership_flows where token = p_token for update;
  if not found then return 'not_found'; end if;

  insert into public.inbound_events (studio_id, provider, external_id)
  values (v.studio_id, 'membership', p_external_id)
  on conflict (provider, external_id) do nothing;
  get diagnostics v_inserted = row_count;
  if v_inserted = 0 then return 'duplicate'; end if;

  if p_event = 'opened' then
    -- Öffnen ändert den Status nicht
    update public.membership_flows set opened_at = coalesce(opened_at, now()) where id = v.id;
  elsif p_event = 'completed' then
    perform private.complete_membership(v.id, 'system', 'Mitgliedschaft abgeschlossen (Rückmeldung des Anmeldeanbieters)');
  elsif p_event = 'unknown' and v.status <> 'completed' then
    update public.membership_flows set status = 'unknown' where id = v.id;
    if v.conversation_id is not null then
      perform private.add_system_message(v.studio_id, v.conversation_id, 'Rückmeldung des Anmeldeanbieters unklar – Abschlussstatus unbekannt.');
    end if;
  end if;
  return 'ok';
end;
$$;

-- Bestätigung durch das Team (z. B. nach Prüfung beim Anbieter)
create or replace function public.staff_confirm_membership(p_flow_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.membership_flows;
begin
  select * into v from public.membership_flows where id = p_flow_id;
  if not found or not private.is_member(v.studio_id) then
    raise exception 'nicht gefunden' using errcode = '42501';
  end if;
  perform private.complete_membership(v.id, 'staff', format('Mitgliedschaft vom Team bestätigt (%s)', private.staff_name(v.studio_id)));
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────
-- Einwilligung in genau eine Erinnerung (deterministisch aus dem Chat)
-- ─────────────────────────────────────────────────────────────────────────
create or replace function public.followup_grant_consent(
  p_studio_id uuid, p_contact_id uuid, p_conversation_id uuid, p_message_id uuid, p_due_at timestamptz
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_created int;
begin
  perform 1 from public.conversations c
   where c.id = p_conversation_id and c.studio_id = p_studio_id and c.contact_id = p_contact_id;
  if not found then
    raise exception 'Gespräch nicht gefunden' using errcode = 'P0002';
  end if;
  -- Ein früherer Widerspruch wird nicht durch den Chat überschrieben
  perform 1 from public.communication_permissions
   where studio_id = p_studio_id and contact_id = p_contact_id and kind = 'followup' and status = 'revoked';
  if found then return false; end if;

  insert into public.communication_permissions (studio_id, contact_id, kind, status, source, evidence_message_id)
  values (p_studio_id, p_contact_id, 'followup', 'granted', 'chat_consent', p_message_id)
  on conflict (studio_id, contact_id, kind) do update
     set status = 'granted', source = 'chat_consent', evidence_message_id = excluded.evidence_message_id;

  insert into public.scheduled_followups (studio_id, contact_id, conversation_id, kind, due_at)
  values (p_studio_id, p_contact_id, p_conversation_id, 'membership_reminder', p_due_at)
  on conflict (studio_id, contact_id, kind) do nothing;
  get diagnostics v_created = row_count;

  perform private.add_system_message(p_studio_id, p_conversation_id, 'Einwilligung in eine einmalige Erinnerung gespeichert.');
  insert into public.audit_events (studio_id, actor_type, action, entity_type, entity_id)
  values (p_studio_id, 'customer', 'permission.followup_granted', 'contact', p_contact_id);
  return v_created = 1;
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────
-- Fällige Erinnerungen verarbeiten (Job; in der Demo über „24 Stunden simulieren“)
-- ─────────────────────────────────────────────────────────────────────────
create or replace function public.process_due_followups(p_studio_id uuid, p_now timestamptz, p_reminder_text text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  f public.scheduled_followups;
  v_conv public.conversations;
  v_flow public.membership_flows;
  v_perm text;
  v_enabled boolean;
  v_sent int := 0;
  v_cancelled int := 0;
  v_skipped int := 0;
  v_paused int := 0;
begin
  select followup_enabled into v_enabled from public.studios where id = p_studio_id;
  if not found then raise exception 'Studio nicht gefunden' using errcode = 'P0002'; end if;

  for f in
    select * from public.scheduled_followups
     where studio_id = p_studio_id and status = 'scheduled' and due_at <= p_now
     order by due_at
     for update skip locked
  loop
    -- Unmittelbar vor dem Versand erneut prüfen
    select * into v_conv from public.conversations where id = f.conversation_id for update;
    select status into v_perm from public.communication_permissions
     where studio_id = f.studio_id and contact_id = f.contact_id and kind = 'followup';
    select * into v_flow from public.membership_flows
     where studio_id = f.studio_id and contact_id = f.contact_id;

    if v_perm is distinct from 'granted' then
      update public.scheduled_followups set status = 'cancelled', status_reason = 'Keine Einwilligung oder abgemeldet' where id = f.id;
      v_cancelled := v_cancelled + 1;
    elsif v_flow.status = 'completed' then
      update public.scheduled_followups set status = 'cancelled', status_reason = 'Anmeldung abgeschlossen' where id = f.id;
      v_cancelled := v_cancelled + 1;
    elsif v_flow.status is null or v_flow.status = 'unknown' then
      -- Kein verlässlicher Status: keine automatische Nachricht, Prüfung durch das Team
      update public.scheduled_followups set status = 'skipped', status_reason = 'Abschlussstatus unbekannt – Prüfung durch das Team' where id = f.id;
      if v_conv.status = 'ai_active' then
        update public.conversations
           set status = 'team_required', handoff_reason = 'Erinnerung nicht gesendet: Abschlussstatus unbekannt',
               ai_epoch = ai_epoch + 1, assistant_state = '{}'::jsonb
         where id = v_conv.id;
      end if;
      perform private.add_system_message(f.studio_id, f.conversation_id, 'Erinnerung nicht gesendet: Abschlussstatus unbekannt – bitte prüfen.');
      v_skipped := v_skipped + 1;
    elsif v_flow.status <> 'sent' then
      update public.scheduled_followups set status = 'cancelled', status_reason = 'Kein Anmeldelink gesendet' where id = f.id;
      v_cancelled := v_cancelled + 1;
    elsif v_conv.status = 'closed' then
      update public.scheduled_followups set status = 'cancelled', status_reason = 'Gespräch abgeschlossen' where id = f.id;
      v_cancelled := v_cancelled + 1;
    elsif v_conv.status in ('team_required', 'team_active') or not v_enabled then
      -- pausiert: bleibt geplant und wird später erneut geprüft
      v_paused := v_paused + 1;
    else
      insert into public.messages (studio_id, conversation_id, role, body, meta)
      values (f.studio_id, f.conversation_id, 'assistant', p_reminder_text, '{"kind":"followup"}'::jsonb);
      update public.conversations set last_message_at = now() where id = v_conv.id;
      update public.scheduled_followups set status = 'sent', sent_at = now(), status_reason = null where id = f.id;
      insert into public.usage_events (studio_id, kind) values (f.studio_id, 'whatsapp_outbound');
      insert into public.audit_events (studio_id, actor_type, action, entity_type, entity_id)
      values (f.studio_id, 'system', 'followup.sent', 'scheduled_followup', f.id);
      v_sent := v_sent + 1;
    end if;
  end loop;

  return jsonb_build_object('sent', v_sent, 'cancelled', v_cancelled, 'skipped', v_skipped, 'paused', v_paused);
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────
-- Rechte
-- ─────────────────────────────────────────────────────────────────────────
revoke all on function public.channel_prepare_membership_link(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.membership_record_event(text, text, text) from public, anon, authenticated;
revoke all on function public.followup_grant_consent(uuid, uuid, uuid, uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.process_due_followups(uuid, timestamptz, text) from public, anon, authenticated;
grant execute on function public.channel_prepare_membership_link(uuid, uuid, uuid) to service_role;
grant execute on function public.membership_record_event(text, text, text) to service_role;
grant execute on function public.followup_grant_consent(uuid, uuid, uuid, uuid, timestamptz) to service_role;
grant execute on function public.process_due_followups(uuid, timestamptz, text) to service_role;

revoke all on function public.staff_confirm_membership(uuid) from public, anon;
grant execute on function public.staff_confirm_membership(uuid) to authenticated;
grant execute on function private.staff_name(uuid) to service_role;
