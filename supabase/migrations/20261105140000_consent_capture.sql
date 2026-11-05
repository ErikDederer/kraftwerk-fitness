-- Einwilligung durch das Team erfassen (Erinnerungen, Werbung) – mit Nachweis:
-- Wie erhalten (Pflicht), optionale Notiz, Zeitpunkt und erfassende Person.

alter table public.communication_permissions
  add column consent_method text check (consent_method in ('reception', 'form', 'email', 'phone', 'other'));

create or replace function public.staff_grant_permission(p_contact_id uuid, p_kind text, p_method text, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.contacts;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if p_kind not in ('followup', 'marketing') then
    raise exception 'ungültig' using errcode = '22023';
  end if;
  if p_method is null or p_method not in ('reception', 'form', 'email', 'phone', 'other') then
    raise exception 'Bitte angeben, wie die Einwilligung erteilt wurde' using errcode = '22023';
  end if;
  if p_method = 'other' and v_note is null then
    raise exception 'Bitte kurz beschreiben, wie die Einwilligung erteilt wurde' using errcode = '22023';
  end if;
  if char_length(v_note) > 200 then
    raise exception 'Notiz zu lang' using errcode = '22023';
  end if;
  select * into v from public.contacts where id = p_contact_id;
  if not found or not private.is_member(v.studio_id) then
    raise exception 'nicht gefunden' using errcode = '42501';
  end if;
  if v.anonymized_at is not null then
    raise exception 'Kontakt ist anonymisiert' using errcode = '22023';
  end if;

  insert into public.communication_permissions (
    studio_id, contact_id, kind, status, source, consent_method, consent_note, consent_at, evidence_message_id, updated_by
  ) values (
    v.studio_id, v.id, p_kind, 'granted', 'staff', p_method, v_note, now(), null, (select auth.uid())
  )
  on conflict (studio_id, contact_id, kind) do update
     set status = 'granted', source = 'staff', consent_method = p_method, consent_note = v_note,
         consent_at = now(), evidence_message_id = null, updated_by = (select auth.uid());
  perform private.audit(v.studio_id, 'staff', 'permission.granted', 'contact', v.id,
    jsonb_build_object('kind', p_kind, 'method', p_method));
end;
$$;

revoke all on function public.staff_grant_permission(uuid, text, text, text) from public, anon;
grant execute on function public.staff_grant_permission(uuid, text, text, text) to authenticated;
