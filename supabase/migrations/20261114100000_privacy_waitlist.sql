-- Datenschutz: Die Warteliste gehört zur Datenauskunft je Kontakt; beim Anonymisieren enden offene Einträge.
-- Idempotent geschrieben (create or replace): darf mehrfach laufen.

CREATE OR REPLACE FUNCTION public.staff_export_contact(p_contact_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    'waitlist', coalesce((
      select jsonb_agg(jsonb_build_object('created_at', w.created_at, 'status', w.status, 'service', s.name,
        'date_from', w.date_from, 'date_to', w.date_to, 'time_of_day', w.time_of_day, 'party_size', w.party_size) order by w.created_at)
      from public.waitlist_entries w
      join public.services s on s.id = w.service_id
      where w.contact_id = v.id), '[]'::jsonb),
    'scheduled_followups', coalesce((
      select jsonb_agg(jsonb_build_object('kind', f.kind, 'status', f.status, 'due_at', f.due_at, 'sent_at', f.sent_at))
      from public.scheduled_followups f where f.contact_id = v.id), '[]'::jsonb)
  ) into v_result;
  perform private.audit(v.business_id, 'staff', 'contact.exported', 'contact', v.id);
  return v_result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.staff_anonymize_contact(p_contact_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
     set status = 'closed', assistant_state = '{}'::jsonb, summary = '', summary_upto = null, summary_upto_id = null, handoff_reason = null, ai_epoch = ai_epoch + 1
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
  -- Warteliste: offene Einträge beenden – es soll niemand mehr angeschrieben werden
  update public.waitlist_entries
     set status = 'cancelled', note = 'Kontakt gelöscht'
   where contact_id = v.id and status in ('waiting', 'offered');
  delete from public.communication_permissions where contact_id = v.id;
  perform private.audit(v.business_id, 'staff', 'contact.anonymized', 'contact', v.id);
end;
$function$;
