-- Aufgabe 49: Terminerinnerung vor dem Termin, Umbuchung und Absage im Chat.

-- ─── Einstellung je Betrieb ───
alter table public.businesses
  add column booking_reminder_hours integer default 24
    check (booking_reminder_hours is null or booking_reminder_hours between 1 and 168);
comment on column public.businesses.booking_reminder_hours is
  'Erinnerung so viele Stunden vor dem Termin (leer = keine Erinnerung). Standard 24.';
grant select (booking_reminder_hours), update (booking_reminder_hours) on public.businesses to authenticated;

-- ─── Stand der Erinnerung je Buchung: höchstens eine ───
alter table public.bookings
  add column reminder_status text check (reminder_status is null or reminder_status in ('sent', 'skipped')),
  add column reminder_at timestamptz,
  add column reminder_note text check (reminder_note is null or char_length(reminder_note) <= 120);
create index bookings_reminder_due_idx on public.bookings (business_id, starts_at)
  where reminder_status is null and status = 'confirmed' and not is_test and conversation_id is not null;

-- Hinweis-Vorlagen (Terminerinnerung) werden getrennt von Werbung gezählt
alter table public.usage_events drop constraint usage_events_kind_check;
alter table public.usage_events add constraint usage_events_kind_check
  check (kind in ('model_call', 'whatsapp_outbound', 'whatsapp_inbound', 'whatsapp_template', 'whatsapp_utility'));

/*
 * Nachricht, die der Betrieb von sich aus schickt (Terminerinnerung, Warteliste) – Regeln vom Server, nie vom Modell:
 * - nicht nach Abmeldung („keine weiteren Nachrichten“)
 * - Messenger-Kanäle (WhatsApp, Instagram, Facebook) erlauben freie Nachrichten nur 24 Stunden nach der letzten
 *   Nachricht der Kundin. Ist das Fenster offen → freie Nachricht (kostenlos). Ist es zu → nur mit freigegebener
 *   Hinweis-Vorlage (p_template_body, nur WhatsApp). Sonst wird nichts gesendet.
 * Ergebnis: sent | sent_template | window_closed | opted_out | not_found
 */
create function public.deliver_proactive_message(
  p_business_id uuid,
  p_conversation_id uuid,
  p_contact_id uuid,
  p_now timestamptz,
  p_kind text,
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
  v_conv public.conversations;
  v_last_customer timestamptz;
  v_window_open boolean;
  v_perm text;
begin
  select status into v_perm from public.communication_permissions
   where business_id = p_business_id and contact_id = p_contact_id and kind = 'followup';
  if v_perm = 'revoked' then return 'opted_out'; end if;

  select * into v_conv from public.conversations
   where id = p_conversation_id and business_id = p_business_id and contact_id = p_contact_id for update;
  if not found then return 'not_found'; end if;

  if v_conv.channel in ('whatsapp', 'instagram', 'facebook') then
    select max(m.created_at) into v_last_customer from public.messages m
     where m.conversation_id = v_conv.id and m.role = 'customer';
    -- eine Stunde Sicherheitsabstand zum 24-Stunden-Fenster
    v_window_open := v_last_customer is not null and v_last_customer > p_now - interval '23 hours';
  else
    v_window_open := true;
  end if;

  if v_window_open then
    insert into public.messages (business_id, conversation_id, role, body, meta)
    values (p_business_id, v_conv.id, 'assistant', p_body, jsonb_build_object('kind', p_kind));
    insert into public.usage_events (business_id, kind) values (p_business_id, 'whatsapp_outbound');
  elsif v_conv.channel = 'whatsapp' and p_template_body is not null and p_template_meta is not null then
    insert into public.messages (business_id, conversation_id, role, body, meta)
    values (p_business_id, v_conv.id, 'assistant', p_template_body, jsonb_build_object('kind', p_kind, 'template', p_template_meta));
    insert into public.usage_events (business_id, kind, units, cost_eur)
    values (p_business_id, 'whatsapp_utility', 1, greatest(coalesce(p_template_cost_eur, 0), 0));
  else
    return 'window_closed';
  end if;

  update public.conversations set last_message_at = p_now where id = v_conv.id;
  return case when v_window_open then 'sent' else 'sent_template' end;
end;
$$;
revoke all on function public.deliver_proactive_message(uuid, uuid, uuid, timestamptz, text, text, text, jsonb, numeric) from public, anon, authenticated;
grant execute on function public.deliver_proactive_message(uuid, uuid, uuid, timestamptz, text, text, text, jsonb, numeric) to service_role;

/*
 * Erinnerung zu einer Buchung senden – atomar und höchstens einmal.
 * Nur bestätigte, echte Buchungen in der Zukunft mit Gespräch; Versandregeln siehe deliver_proactive_message.
 */
create function public.send_booking_reminder(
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
  v_outcome text;
begin
  select * into v from public.bookings where id = p_booking_id and business_id = p_business_id for update;
  if not found then return 'not_found'; end if;
  if v.reminder_status is not null then return 'already'; end if;
  if v.status <> 'confirmed' or v.is_test or v.starts_at <= p_now or v.conversation_id is null then
    update public.bookings set reminder_status = 'skipped', reminder_at = p_now, reminder_note = 'nicht mehr fällig' where id = v.id;
    return 'not_due';
  end if;

  v_outcome := public.deliver_proactive_message(
    v.business_id, v.conversation_id, v.contact_id, p_now, 'booking_reminder', p_body, p_template_body, p_template_meta, p_template_cost_eur);
  if v_outcome = 'not_found' then return 'not_found'; end if;

  if v_outcome in ('sent', 'sent_template') then
    update public.bookings set reminder_status = 'sent', reminder_at = p_now,
      reminder_note = case when v_outcome = 'sent' then 'frei' else 'Vorlage' end where id = v.id;
    insert into public.audit_events (business_id, actor_type, action, entity_type, entity_id, details)
    values (v.business_id, 'system', 'booking.reminder_sent', 'booking', v.id, jsonb_build_object('template', v_outcome = 'sent_template'));
  else
    update public.bookings set reminder_status = 'skipped', reminder_at = p_now,
      reminder_note = case when v_outcome = 'opted_out' then 'abgemeldet' else 'Nachrichtenfenster geschlossen' end where id = v.id;
    insert into public.audit_events (business_id, actor_type, action, entity_type, entity_id, details)
    values (v.business_id, 'system', 'booking.reminder_skipped', 'booking', v.id, jsonb_build_object('reason', v_outcome));
  end if;
  return v_outcome;
end;
$$;
revoke all on function public.send_booking_reminder(uuid, uuid, timestamptz, text, text, jsonb, numeric) from public, anon, authenticated;
grant execute on function public.send_booking_reminder(uuid, uuid, timestamptz, text, text, jsonb, numeric) to service_role;

/*
 * Absage durch die Kundin im Chat. Nur die eigene, bestätigte, noch nicht begonnene Buchung –
 * Betrieb und Kontakt kommen aus dem Serverkontext des Gesprächs, nie aus Modellargumenten.
 */
create function public.customer_cancel_booking(p_business_id uuid, p_contact_id uuid, p_booking_id uuid, p_reason text default 'cancelled')
returns text
language plpgsql
set search_path = ''
as $$
declare
  v public.bookings;
begin
  select * into v from public.bookings
   where id = p_booking_id and business_id = p_business_id and contact_id = p_contact_id for update;
  if not found then return 'not_found'; end if;
  if v.status = 'cancelled' then return 'already_cancelled'; end if;
  if v.starts_at <= now() then return 'started'; end if;
  update public.bookings set status = 'cancelled', cancelled_at = now() where id = v.id;
  insert into public.audit_events (business_id, actor_type, action, entity_type, entity_id, details)
  values (v.business_id, 'assistant', case when v.is_test then 'booking.test_cancelled' else 'booking.cancelled_by_customer' end,
          'booking', v.id, jsonb_build_object('reason', left(coalesce(p_reason, ''), 40)));
  return 'cancelled';
end;
$$;
revoke all on function public.customer_cancel_booking(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.customer_cancel_booking(uuid, uuid, uuid, text) to service_role;
