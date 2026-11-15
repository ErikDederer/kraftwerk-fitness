-- Leads aus Lead-Anzeigen: Am besten schreibt der Lead selbst (Click-to-WhatsApp). Tut er das nicht innerhalb der
-- eingestellten Zeit, schreibt der Betrieb ihn EINMAL mit einer freigegebenen Vorlage an – nur mit Einwilligung aus
-- dem Formular, nie nach Abmeldung, höchstens eine Werbe-Nachricht je Person und Quartal.
-- Idempotent geschrieben: darf mehrfach laufen.

alter table public.businesses
  add column if not exists lead_contact_after_minutes integer default 120
    check (lead_contact_after_minutes is null or lead_contact_after_minutes between 15 and 2880);
comment on column public.businesses.lead_contact_after_minutes is
  'Lead aus einer Anzeige nach so vielen Minuten selbst anschreiben, wenn er nicht geschrieben hat (leer = nie)';
grant select (lead_contact_after_minutes) on public.businesses to authenticated;

alter table public.meta_lead_events
  add column if not exists first_contact_status text
    check (first_contact_status is null or first_contact_status in ('sending', 'sent', 'self', 'skipped', 'failed')),
  add column if not exists first_contact_at timestamptz,
  add column if not exists first_contact_note text check (first_contact_note is null or char_length(first_contact_note) <= 120);
create index if not exists meta_lead_events_pending_idx on public.meta_lead_events (business_id, created_at)
  where first_contact_status is null and consent;

/*
 * Reserviert den Erstkontakt zu einem Lead – atomar. Ergebnis:
 *  claimed    → darf jetzt gesendet werden (Quartalsgrenze ist gebucht)
 *  self       → der Lead hat inzwischen selbst geschrieben: nichts senden
 *  no_consent / quarter_cap / gone → übersprungen, mit Begründung
 */
create or replace function public.claim_lead_first_contact(p_business_id uuid, p_event_id uuid, p_now timestamptz, p_quarter text)
returns table (outcome text, contact_id uuid, display_name text, phone text, chatwoot_contact_id bigint)
language plpgsql
set search_path = ''
as $$
#variable_conflict use_column
declare
  e public.meta_lead_events;
  c public.contacts;
  v_perm text;
  v_skip text;
begin
  select * into e from public.meta_lead_events where id = p_event_id and business_id = p_business_id for update;
  if not found or e.first_contact_status is not null then
    return query select 'already'::text, null::uuid, null::text, null::text, null::bigint; return;
  end if;
  select * into c from public.contacts where id = e.contact_id and business_id = p_business_id and anonymized_at is null;
  if not found or c.phone is null then
    v_skip := 'gone';
  else
    -- Der Lead hat selbst geschrieben (z. B. über den WhatsApp-Knopf der Anzeige): Gespräch läuft bereits
    perform 1 from public.messages m
      join public.conversations v on v.id = m.conversation_id
     where v.business_id = p_business_id and v.contact_id = c.id and m.role = 'customer';
    if found then
      update public.meta_lead_events set first_contact_status = 'self', first_contact_at = p_now, first_contact_note = 'hat selbst geschrieben' where id = e.id;
      return query select 'self'::text, c.id, null::text, null::text, null::bigint; return;
    end if;
    select status into v_perm from public.communication_permissions
     where business_id = p_business_id and contact_id = c.id and kind = 'marketing';
    if not e.consent or v_perm is distinct from 'granted' then
      v_skip := 'no_consent';
    else
      begin
        insert into public.marketing_sends (business_id, contact_id, quarter) values (p_business_id, c.id, p_quarter);
      exception when unique_violation then
        v_skip := 'quarter_cap';
      end;
    end if;
  end if;

  if v_skip is not null then
    update public.meta_lead_events set first_contact_status = 'skipped', first_contact_at = p_now,
      first_contact_note = case v_skip when 'no_consent' then 'keine Einwilligung' when 'quarter_cap' then 'in diesem Quartal schon angeschrieben' else 'Kontakt nicht mehr vorhanden' end
     where id = e.id;
    return query select v_skip, null::uuid, null::text, null::text, null::bigint; return;
  end if;

  update public.meta_lead_events set first_contact_status = 'sending', first_contact_at = p_now where id = e.id;
  return query select 'claimed'::text, c.id, c.display_name, c.phone, c.chatwoot_contact_id;
end;
$$;
revoke all on function public.claim_lead_first_contact(uuid, uuid, timestamptz, text) from public, anon, authenticated;
grant execute on function public.claim_lead_first_contact(uuid, uuid, timestamptz, text) to service_role;

create or replace function public.complete_lead_first_contact(p_business_id uuid, p_event_id uuid, p_ok boolean, p_quarter text, p_error text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  e public.meta_lead_events;
begin
  select * into e from public.meta_lead_events where id = p_event_id and business_id = p_business_id and first_contact_status = 'sending' for update;
  if not found then return; end if;
  if p_ok then
    update public.meta_lead_events set first_contact_status = 'sent', first_contact_note = null where id = e.id;
    insert into public.audit_events (business_id, actor_type, action, entity_type, entity_id)
    values (p_business_id, 'system', 'contact.lead_first_contact_sent', 'contact', e.contact_id);
  else
    update public.meta_lead_events set first_contact_status = 'failed', first_contact_note = left(coalesce(p_error, 'Fehler'), 120) where id = e.id;
    -- nicht gesendet: die Quartalsgrenze wird wieder frei
    delete from public.marketing_sends
     where business_id = p_business_id and contact_id = e.contact_id and quarter = p_quarter and campaign_id is null;
  end if;
end;
$$;
revoke all on function public.complete_lead_first_contact(uuid, uuid, boolean, text, text) from public, anon, authenticated;
grant execute on function public.complete_lead_first_contact(uuid, uuid, boolean, text, text) to service_role;
