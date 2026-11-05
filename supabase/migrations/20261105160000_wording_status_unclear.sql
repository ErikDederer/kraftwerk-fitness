-- Einheitliche Begriffe: „Status unklar“ statt „unbekannt“ in Systemhinweisen (Funktionen unverändert bis auf die Texte).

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
      perform private.add_system_message(v.studio_id, v.conversation_id, 'Rückmeldung des Anmeldeanbieters unklar – Status unklar, bitte prüfen.');
    end if;
  end if;
  return 'ok';
end;
$$;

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
      update public.scheduled_followups set status = 'skipped', status_reason = 'Abschlussstatus unklar – Prüfung durch das Team' where id = f.id;
      if v_conv.status = 'ai_active' then
        update public.conversations
           set status = 'team_required', handoff_reason = 'Erinnerung nicht gesendet: Abschlussstatus unklar',
               ai_epoch = ai_epoch + 1, assistant_state = '{}'::jsonb
         where id = v_conv.id;
      end if;
      perform private.add_system_message(f.studio_id, f.conversation_id, 'Erinnerung nicht gesendet: Abschlussstatus unklar – bitte prüfen.');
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

-- Tarifbeschreibung: „Kunden zurückholen“ statt „Kampagnen“
update public.plans set description = 'Alle Kanäle, CRM, Kunden zurückholen und Dashboard.' where code = 'pro';
