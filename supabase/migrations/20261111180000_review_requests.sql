-- Aufgabe 53: Bitte um eine Bewertung nach dem Termin. Standard aus. Nur mit Einwilligung im Chat,
-- nie nach Abmeldung, höchstens eine je Buchung und je Person höchstens eine in 90 Tagen.
-- Idempotent geschrieben: darf mehrfach laufen (z. B. von Hand eingespielt in der öffentlichen Demo).

alter table public.businesses
  add column if not exists review_request_enabled boolean not null default false,
  add column if not exists review_url text check (review_url is null or (review_url ~ '^https://[^[:space:]]+$' and char_length(review_url) between 12 and 300));
comment on column public.businesses.review_url is 'Link zur Bewertungsseite (z. B. Google-Profil); ohne Link keine Bewertungsbitte';
grant select (review_request_enabled, review_url) on public.businesses to authenticated;

alter table public.bookings
  add column if not exists review_status text check (review_status is null or review_status in ('sent', 'skipped')),
  add column if not exists review_at timestamptz;
create index if not exists bookings_review_due_idx on public.bookings (business_id, ends_at)
  where review_status is null and status = 'confirmed' and not is_test and conversation_id is not null;

alter table public.communication_permissions drop constraint if exists communication_permissions_kind_check;
alter table public.communication_permissions add constraint communication_permissions_kind_check
  check (kind in ('followup', 'marketing', 'review'));

/* Antwort auf die Einwilligungsfrage (deterministisch vom Server ausgewertet, nie vom Modell). */
create or replace function public.review_record_consent(p_business_id uuid, p_contact_id uuid, p_conversation_id uuid, p_message_id uuid, p_granted boolean)
returns void
language plpgsql
set search_path = ''
as $$
begin
  perform 1 from public.conversations c
   where c.id = p_conversation_id and c.business_id = p_business_id and c.contact_id = p_contact_id;
  if not found then raise exception 'Gespräch nicht gefunden' using errcode = 'P0002'; end if;
  insert into public.communication_permissions (business_id, contact_id, kind, status, source, evidence_message_id)
  values (p_business_id, p_contact_id, 'review', case when p_granted then 'granted' else 'revoked' end,
          case when p_granted then 'chat_consent' else 'chat_opt_out' end, p_message_id)
  on conflict (business_id, contact_id, kind) do update
     set status = excluded.status, source = excluded.source, evidence_message_id = excluded.evidence_message_id;
  insert into public.audit_events (business_id, actor_type, action, entity_type, entity_id)
  values (p_business_id, 'customer', case when p_granted then 'permission.review_granted' else 'permission.review_declined' end, 'contact', p_contact_id);
end;
$$;
revoke all on function public.review_record_consent(uuid, uuid, uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.review_record_consent(uuid, uuid, uuid, uuid, boolean) to service_role;

/* Bewertungsbitte zu einer vergangenen Buchung – atomar, höchstens einmal; Versandregeln wie bei Erinnerungen. */
create or replace function public.send_review_request(
  p_business_id uuid,
  p_booking_id uuid,
  p_now timestamptz,
  p_body text,
  p_template_body text default null,
  p_template_meta jsonb default null,
  p_template_cost_eur numeric default 0
)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v public.bookings;
  v_enabled boolean;
  v_perm text;
  v_outcome text;
begin
  select * into v from public.bookings where id = p_booking_id and business_id = p_business_id for update;
  if not found then return 'not_found'; end if;
  if v.review_status is not null then return 'already'; end if;
  select b.review_request_enabled and b.review_url is not null into v_enabled from public.businesses b where b.id = p_business_id;
  if not coalesce(v_enabled, false) then return 'disabled'; end if;
  if v.status <> 'confirmed' or v.is_test or v.ends_at > p_now or v.conversation_id is null then return 'not_due'; end if;

  select status into v_perm from public.communication_permissions
   where business_id = v.business_id and contact_id = v.contact_id and kind = 'review';
  if v_perm is distinct from 'granted' then
    update public.bookings set review_status = 'skipped', review_at = p_now where id = v.id;
    return 'no_consent';
  end if;
  -- je Person höchstens eine Bitte in 90 Tagen
  perform 1 from public.bookings b
   where b.business_id = v.business_id and b.contact_id = v.contact_id and b.review_status = 'sent' and b.review_at > p_now - interval '90 days';
  if found then
    update public.bookings set review_status = 'skipped', review_at = p_now where id = v.id;
    return 'recently_asked';
  end if;

  v_outcome := public.deliver_proactive_message(
    v.business_id, v.conversation_id, v.contact_id, p_now, 'review_request', p_body, p_template_body, p_template_meta, p_template_cost_eur);
  if v_outcome = 'not_found' then return 'not_found'; end if;
  update public.bookings set review_status = case when v_outcome in ('sent', 'sent_template') then 'sent' else 'skipped' end, review_at = p_now where id = v.id;
  insert into public.audit_events (business_id, actor_type, action, entity_type, entity_id, details)
  values (v.business_id, 'system', case when v_outcome in ('sent', 'sent_template') then 'booking.review_requested' else 'booking.review_skipped' end,
          'booking', v.id, jsonb_build_object('outcome', v_outcome));
  return v_outcome;
end;
$$;
revoke all on function public.send_review_request(uuid, uuid, timestamptz, text, text, jsonb, numeric) from public, anon, authenticated;
grant execute on function public.send_review_request(uuid, uuid, timestamptz, text, text, jsonb, numeric) to service_role;
