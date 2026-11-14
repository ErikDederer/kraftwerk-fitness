-- Aufgabe 41: Meta-Anbindungen. Vorlagenstatus aus Meta, Leads aus Lead-Anzeigen (Webhook), Herkunft „Anzeige“.
-- Idempotent geschrieben: darf mehrfach laufen (z. B. von Hand eingespielt in der öffentlichen Demo).

alter table public.contacts drop constraint if exists contacts_source_check;
alter table public.contacts add constraint contacts_source_check
  check (source in ('website', 'instagram_form', 'import', 'whatsapp_link', 'whatsapp', 'instagram', 'facebook', 'web_widget', 'other', 'lead_ad', 'whatsapp_ad'));

alter table public.communication_permissions drop constraint if exists communication_permissions_source_check;
alter table public.communication_permissions add constraint communication_permissions_source_check
  check (source in ('chat_consent', 'chat_opt_out', 'staff', 'import', 'lead_form'));

-- Zuordnung eingehender Webhooks: Facebook-Seite → Betrieb (ohne Entschlüsseln der Zugangsdaten)
create index if not exists connections_meta_page_idx on public.connections ((config ->> 'pageId')) where provider = 'meta';

alter table public.message_templates add column if not exists synced_at timestamptz;
comment on column public.message_templates.synced_at is 'Zeitpunkt, zu dem der Status zuletzt aus Meta übernommen wurde (leer = von Hand gepflegt)';

-- Jeder Lead genau einmal (Meta stellt Webhooks mehrfach zu)
create table if not exists public.meta_lead_events (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  leadgen_id text not null check (leadgen_id ~ '^[0-9]{5,30}$'),
  contact_id uuid references public.contacts (id) on delete set null,
  outcome text not null check (outcome in ('created', 'updated', 'no_phone')),
  consent boolean not null default false,
  created_at timestamptz not null default now(),
  unique (business_id, leadgen_id)
);
comment on table public.meta_lead_events is 'Verarbeitete Leads aus Meta-Lead-Anzeigen (Idempotenz und Nachweis der Einwilligung aus dem Formular).';
create index if not exists meta_lead_events_contact_idx on public.meta_lead_events (contact_id);
alter table public.meta_lead_events enable row level security;
drop policy if exists meta_lead_events_select on public.meta_lead_events;
create policy meta_lead_events_select on public.meta_lead_events for select to authenticated
  using (business_id in (select private.member_business_ids()));
revoke all on public.meta_lead_events from anon, authenticated;
grant select on public.meta_lead_events to authenticated;

/*
 * Lead aus einer Lead-Anzeige übernehmen (nur Server). Idempotent je Lead.
 * Einwilligung in Werbung wird nur gespeichert, wenn das Formular sie ausdrücklich enthält (p_consent) –
 * und ein früherer Widerspruch wird nie überschrieben.
 */
create or replace function public.record_lead_ad(
  p_business_id uuid,
  p_leadgen_id text,
  p_name text,
  p_phone text,
  p_consent boolean,
  p_consent_note text
)
returns table (outcome text, contact_id uuid)
language plpgsql
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_contact uuid;
  v_outcome text;
  v_name text := left(coalesce(nullif(trim(p_name), ''), 'Kontakt aus Anzeige'), 120);
begin
  perform 1 from public.meta_lead_events e where e.business_id = p_business_id and e.leadgen_id = p_leadgen_id;
  if found then return query select 'duplicate'::text, null::uuid; return; end if;

  if p_phone is null or p_phone !~ '^\+[1-9][0-9]{6,14}$' then
    insert into public.meta_lead_events (business_id, leadgen_id, outcome, consent) values (p_business_id, p_leadgen_id, 'no_phone', false);
    return query select 'no_phone'::text, null::uuid; return;
  end if;

  select c.id into v_contact from public.contacts c where c.business_id = p_business_id and c.phone = p_phone and c.anonymized_at is null;
  if found then
    v_outcome := 'updated';
  else
    insert into public.contacts (business_id, display_name, phone, source, lifecycle)
    values (p_business_id, v_name, p_phone, 'lead_ad', 'lead') returning id into v_contact;
    v_outcome := 'created';
  end if;

  if coalesce(p_consent, false) then
    insert into public.communication_permissions (business_id, contact_id, kind, status, source, consent_method, consent_note, consent_at)
    values (p_business_id, v_contact, 'marketing', 'granted', 'lead_form', 'form', left(coalesce(p_consent_note, 'Lead-Formular'), 200), now())
    on conflict (business_id, contact_id, kind) do nothing;
  end if;

  insert into public.meta_lead_events (business_id, leadgen_id, contact_id, outcome, consent)
  values (p_business_id, p_leadgen_id, v_contact, v_outcome, coalesce(p_consent, false));
  insert into public.audit_events (business_id, actor_type, action, entity_type, entity_id, details)
  values (p_business_id, 'system', 'contact.lead_ad_received', 'contact', v_contact, jsonb_build_object('consent', coalesce(p_consent, false), 'new', v_outcome = 'created'));
  return query select v_outcome, v_contact;
end;
$$;
revoke all on function public.record_lead_ad(uuid, text, text, text, boolean, text) from public, anon, authenticated;
grant execute on function public.record_lead_ad(uuid, text, text, text, boolean, text) to service_role;
