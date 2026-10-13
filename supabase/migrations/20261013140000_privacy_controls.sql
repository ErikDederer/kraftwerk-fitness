-- Datenschutzfunktionen: Export, Anonymisierung, Widerruf durch das Team, Aufbewahrungsfristen

-- Export aller zu einem Kontakt gespeicherten Daten (Art. 15/20 DSGVO) – nur Inhaber·in/Admin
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
  if not found or not private.is_admin(v.studio_id) then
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
    'appointments', coalesce((
      select jsonb_agg(jsonb_build_object('starts_at', a.starts_at, 'ends_at', a.ends_at, 'status', a.status,
        'service', s.name, 'trainer', t.name) order by a.starts_at)
      from public.appointments a
      join public.services s on s.id = a.service_id
      join public.trainers t on t.id = a.trainer_id
      where a.contact_id = v.id), '[]'::jsonb),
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
  perform private.audit(v.studio_id, 'staff', 'contact.exported', 'contact', v.id);
  return v_result;
end;
$$;

-- Anonymisierung (Art. 17 DSGVO): entfernt Identität und Inhalte, behält anonyme Statistik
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
  if not found or not private.is_admin(v.studio_id) then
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
  update public.appointments
     set status = 'cancelled', cancelled_at = now()
   where contact_id = v.id and status = 'confirmed' and starts_at > now();
  update public.scheduled_followups
     set status = 'cancelled', status_reason = 'Kontakt gelöscht'
   where contact_id = v.id and status = 'scheduled';
  -- Anmeldelink unbrauchbar machen
  update public.membership_flows
     set token = encode(extensions.gen_random_bytes(24), 'hex')
   where contact_id = v.id;
  delete from public.communication_permissions where contact_id = v.id;
  perform private.audit(v.studio_id, 'staff', 'contact.anonymized', 'contact', v.id);
end;
$$;

-- Widerruf durch das Team (z. B. telefonisch erklärter Widerspruch). Erteilen ist bewusst nicht möglich.
create or replace function public.staff_revoke_permission(p_contact_id uuid, p_kind text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.contacts;
begin
  if p_kind not in ('followup', 'marketing') then
    raise exception 'ungültig' using errcode = '22023';
  end if;
  select * into v from public.contacts where id = p_contact_id;
  if not found or not private.is_member(v.studio_id) then
    raise exception 'nicht gefunden' using errcode = '42501';
  end if;
  insert into public.communication_permissions (studio_id, contact_id, kind, status, source, updated_by)
  values (v.studio_id, v.id, p_kind, 'revoked', 'staff', (select auth.uid()))
  on conflict (studio_id, contact_id, kind) do update
     set status = 'revoked', source = 'staff', updated_by = (select auth.uid());
  if p_kind = 'followup' then
    update public.scheduled_followups
       set status = 'cancelled', status_reason = 'Widerspruch (vom Team erfasst)'
     where contact_id = v.id and status = 'scheduled';
  end if;
  perform private.audit(v.studio_id, 'staff', 'permission.revoked', 'contact', v.id, jsonb_build_object('kind', p_kind));
end;
$$;

-- Aufbewahrung: Inhalte abgeschlossener Gespräche nach der vom Studio festgelegten Frist löschen.
-- Ohne festgelegte Frist passiert nichts (keine erfundene Standardfrist).
create or replace function public.apply_retention(p_studio_id uuid, p_now timestamptz)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_days integer;
  v_count integer;
begin
  select retention_days_closed_conversations into v_days from public.studios where id = p_studio_id;
  if v_days is null then
    return 0;
  end if;
  update public.messages m
     set body = '[nach Aufbewahrungsfrist gelöscht]', meta = '{}'::jsonb
    from public.conversations c
   where c.id = m.conversation_id
     and c.studio_id = p_studio_id
     and c.status = 'closed'
     and c.last_message_at < p_now - make_interval(days => v_days)
     and m.body not in ('[nach Aufbewahrungsfrist gelöscht]', '[gelöscht]');
  get diagnostics v_count = row_count;
  if v_count > 0 then
    insert into public.audit_events (studio_id, actor_type, action, details)
    values (p_studio_id, 'system', 'retention.applied', jsonb_build_object('messages', v_count, 'days', v_days));
  end if;
  return v_count;
end;
$$;

revoke all on function public.staff_export_contact(uuid) from public, anon;
revoke all on function public.staff_anonymize_contact(uuid) from public, anon;
revoke all on function public.staff_revoke_permission(uuid, text) from public, anon;
grant execute on function public.staff_export_contact(uuid) to authenticated;
grant execute on function public.staff_anonymize_contact(uuid) to authenticated;
grant execute on function public.staff_revoke_permission(uuid, text) to authenticated;
revoke all on function public.apply_retention(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.apply_retention(uuid, timestamptz) to service_role;
