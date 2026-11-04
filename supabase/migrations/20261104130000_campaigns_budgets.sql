-- Tarife, Budgets, Vorlagen, Kampagnen (Reaktivierung, Import)
-- Grundsätze:
--   * Tarife sind Daten (nicht im Code). Budgetgrenzen betreffen NUR Marketing –
--     Antworten an Kund·innen werden nie aus Budgetgründen gestoppt.
--   * Marketing nur mit dokumentierter Einwilligung, nie nach Abmeldung,
--     höchstens eine Marketing-Nachricht pro Person und Quartal (Unique-Constraint).

-- ─────────────────────────────────────────────────────────────────────────
-- Tarife & Abos
-- ─────────────────────────────────────────────────────────────────────────
create table public.plans (
  code text primary key check (code ~ '^[a-z0-9_]{2,30}$'),
  name text not null check (char_length(name) between 1 and 60),
  description text not null default '' check (char_length(description) <= 300),
  monthly_price_cents integer not null check (monthly_price_cents >= 0),
  included_budget_cents integer not null check (included_budget_cents >= 0),
  -- Rabatt in Prozent für jedes weitere Studio derselben Kette
  chain_discount_percent smallint not null default 20 check (chain_discount_percent between 0 and 90),
  features text[] not null default '{}',
  stripe_price_id text check (char_length(stripe_price_id) <= 100),
  active boolean not null default true,
  sort smallint not null default 0
);
alter table public.plans enable row level security;
-- Öffentliche Preisliste (Landingpage, Registrierung)
create policy plans_select on public.plans for select to anon, authenticated using (active);
revoke all on public.plans from anon, authenticated;
grant select on public.plans to anon, authenticated;

insert into public.plans (code, name, description, monthly_price_cents, included_budget_cents, chain_discount_percent, features, sort) values
  ('start', 'Start', 'WhatsApp und Social-Leads, Lead-Assistent, Probetraining-Buchung.', 24900, 6000, 20,
   array['whatsapp', 'social_leads', 'lead_assistant', 'trial_booking'], 1),
  ('pro', 'Pro', 'Alle Kanäle, CRM, Reaktivierung, Kampagnen und Dashboard.', 44900, 15000, 20,
   array['whatsapp', 'social_leads', 'lead_assistant', 'trial_booking', 'all_channels', 'crm', 'reactivation', 'campaigns', 'dashboard'], 2);

-- Abrechnungskonto (Kette): mehrere Studios, eine Rechnung
create table public.billing_accounts (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  owner_user_id uuid references auth.users (id) on delete set null,
  stripe_customer_id text unique check (char_length(stripe_customer_id) <= 100),
  created_at timestamptz not null default now()
);

create table public.studio_subscriptions (
  studio_id uuid primary key references public.studios (id) on delete cascade,
  billing_account_id uuid references public.billing_accounts (id) on delete set null,
  plan_code text not null references public.plans (code),
  status text not null default 'trialing' check (status in ('trialing', 'active', 'past_due', 'canceled')),
  -- Verhalten bei ausgeschöpftem Budget (nur Marketing!)
  overage_policy text not null default 'stop_marketing' check (overage_policy in ('stop_marketing', 'pay_as_you_go')),
  stripe_subscription_id text unique check (char_length(stripe_subscription_id) <= 100),
  current_period_end timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger touch_updated_at before update on public.studio_subscriptions
  for each row execute function private.touch_updated_at();

alter table public.billing_accounts enable row level security;
alter table public.studio_subscriptions enable row level security;
create policy billing_accounts_select on public.billing_accounts for select to authenticated using (
  owner_user_id = (select auth.uid())
  or exists (select 1 from public.studio_subscriptions s where s.billing_account_id = billing_accounts.id and (select private.is_admin(s.studio_id)))
);
create policy studio_subscriptions_select on public.studio_subscriptions
  for select to authenticated using ((select private.is_member(studio_id)));
create policy studio_subscriptions_update on public.studio_subscriptions
  for update to authenticated using ((select private.is_admin(studio_id))) with check ((select private.is_admin(studio_id)));
revoke all on public.billing_accounts, public.studio_subscriptions from anon, authenticated;
grant select (id, name, owner_user_id, created_at) on public.billing_accounts to authenticated;
grant select on public.studio_subscriptions to authenticated;
-- Nur die Budgetregel ist durch Inhaber·in/Admin änderbar; Tarif/Status setzt die Abrechnung (Service-Rolle)
grant update (overage_policy) on public.studio_subscriptions to authenticated;

-- ─────────────────────────────────────────────────────────────────────────
-- Kosten & Budgetwarnungen
-- ─────────────────────────────────────────────────────────────────────────
alter table public.usage_events
  add column cost_eur numeric(12, 6) not null default 0 check (cost_eur >= 0),
  drop constraint usage_events_kind_check,
  add constraint usage_events_kind_check check (kind in ('model_call', 'whatsapp_outbound', 'whatsapp_inbound', 'whatsapp_template'));

create table public.budget_alerts (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null references public.studios (id) on delete cascade,
  period_start date not null,
  threshold_percent smallint not null check (threshold_percent in (80, 100)),
  spent_eur numeric(12, 2) not null,
  budget_eur numeric(12, 2) not null,
  acknowledged_at timestamptz,
  created_at timestamptz not null default now(),
  unique (studio_id, period_start, threshold_percent)
);
alter table public.budget_alerts enable row level security;
create policy budget_alerts_select on public.budget_alerts for select to authenticated using ((select private.is_admin(studio_id)));
create policy budget_alerts_update on public.budget_alerts for update to authenticated
  using ((select private.is_admin(studio_id))) with check ((select private.is_admin(studio_id)));
revoke all on public.budget_alerts from anon, authenticated;
grant select on public.budget_alerts to authenticated;
grant update (acknowledged_at) on public.budget_alerts to authenticated;

-- ─────────────────────────────────────────────────────────────────────────
-- Kontakte: Import-Felder, Einwilligungsnachweis
-- ─────────────────────────────────────────────────────────────────────────
alter table public.contacts
  add column last_visit_at timestamptz;

alter table public.communication_permissions
  add column consent_note text check (char_length(consent_note) <= 200),
  add column consent_at timestamptz,
  drop constraint communication_permissions_source_check,
  add constraint communication_permissions_source_check check (source in ('chat_consent', 'chat_opt_out', 'staff', 'import'));

-- ─────────────────────────────────────────────────────────────────────────
-- WhatsApp-Vorlagen
-- ─────────────────────────────────────────────────────────────────────────
create table public.message_templates (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null references public.studios (id) on delete cascade,
  name text not null check (name ~ '^[a-z0-9_]{1,60}$'),
  language text not null default 'de' check (language ~ '^[a-z]{2}(_[A-Z]{2})?$'),
  category text not null default 'marketing' check (category in ('marketing', 'utility')),
  -- Platzhalter {{1}} = Vorname
  body text not null check (char_length(body) between 1 and 1024),
  status text not null default 'draft' check (status in ('draft', 'submitted', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (studio_id, name, language),
  unique (studio_id, id)
);
create trigger touch_updated_at before update on public.message_templates
  for each row execute function private.touch_updated_at();
create trigger forbid_studio_change before update on public.message_templates
  for each row execute function private.forbid_studio_change();

-- ─────────────────────────────────────────────────────────────────────────
-- Kampagnen
-- ─────────────────────────────────────────────────────────────────────────
create table public.campaigns (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null references public.studios (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  kind text not null check (kind in ('reactivation', 'import')),
  template_id uuid not null,
  status text not null default 'draft'
    check (status in ('draft', 'running', 'paused', 'paused_budget', 'completed', 'cancelled')),
  inactive_days integer check (inactive_days between 14 and 730),
  batch_size smallint not null default 20 check (batch_size between 1 and 50),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (studio_id, id),
  foreign key (studio_id, template_id) references public.message_templates (studio_id, id)
);
create trigger touch_updated_at before update on public.campaigns
  for each row execute function private.touch_updated_at();
create trigger forbid_studio_change before update on public.campaigns
  for each row execute function private.forbid_studio_change();

create table public.campaign_recipients (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null references public.studios (id) on delete cascade,
  campaign_id uuid not null,
  contact_id uuid not null,
  status text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'skipped', 'failed')),
  skip_reason text check (char_length(skip_reason) <= 120),
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  unique (campaign_id, contact_id),
  foreign key (studio_id, campaign_id) references public.campaigns (studio_id, id) on delete cascade,
  foreign key (studio_id, contact_id) references public.contacts (studio_id, id) on delete cascade
);
create index on public.campaign_recipients (campaign_id, status);

-- Höchstens eine Marketing-Nachricht je Person und Quartal – auch über Kampagnen hinweg
create table public.marketing_sends (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null references public.studios (id) on delete cascade,
  contact_id uuid not null,
  quarter text not null check (quarter ~ '^[0-9]{4}-Q[1-4]$'),
  campaign_id uuid,
  sent_at timestamptz not null default now(),
  unique (studio_id, contact_id, quarter),
  foreign key (studio_id, contact_id) references public.contacts (studio_id, id) on delete cascade
);

alter table public.message_templates enable row level security;
alter table public.campaigns enable row level security;
alter table public.campaign_recipients enable row level security;
alter table public.marketing_sends enable row level security;
create policy message_templates_select on public.message_templates for select to authenticated using ((select private.is_member(studio_id)));
create policy campaigns_select on public.campaigns for select to authenticated using ((select private.is_member(studio_id)));
create policy campaign_recipients_select on public.campaign_recipients for select to authenticated using ((select private.is_admin(studio_id)));
create policy marketing_sends_select on public.marketing_sends for select to authenticated using ((select private.is_admin(studio_id)));
revoke all on public.message_templates, public.campaigns, public.campaign_recipients, public.marketing_sends from anon, authenticated;
grant select on public.message_templates, public.campaigns, public.campaign_recipients, public.marketing_sends to authenticated;
-- Schreiben ausschließlich über Server-Aktionen nach Rollen- und Tarifprüfung (Service-Rolle)

-- ─────────────────────────────────────────────────────────────────────────
-- Versand eines Kampagnenpakets – alle Regeln atomar in der Datenbank
-- ─────────────────────────────────────────────────────────────────────────
create or replace function public.campaign_claim_batch(p_studio_id uuid, p_campaign_id uuid, p_quarter text, p_limit integer)
returns table (recipient_id uuid, contact_id uuid, display_name text, phone text, chatwoot_contact_id bigint)
language plpgsql
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  r record;
  v_claimed int := 0;
  v_inserted int;
begin
  for r in
    select cr.id, cr.contact_id, c.display_name, c.phone, c.chatwoot_contact_id, c.anonymized_at,
           (select p.status from public.communication_permissions p
             where p.studio_id = p_studio_id and p.contact_id = cr.contact_id and p.kind = 'marketing') as marketing
      from public.campaign_recipients cr
      join public.contacts c on c.id = cr.contact_id and c.studio_id = cr.studio_id
     where cr.studio_id = p_studio_id and cr.campaign_id = p_campaign_id and cr.status = 'queued'
     order by cr.created_at
     limit greatest(1, least(p_limit, 50)) * 3
     for update of cr skip locked
  loop
    exit when v_claimed >= p_limit;
    if r.anonymized_at is not null then
      update public.campaign_recipients set status = 'skipped', skip_reason = 'anonymisiert' where id = r.id;
    elsif r.marketing is distinct from 'granted' then
      update public.campaign_recipients set status = 'skipped',
        skip_reason = case when r.marketing = 'revoked' then 'abgemeldet' else 'keine Einwilligung' end where id = r.id;
    elsif r.phone is null then
      update public.campaign_recipients set status = 'skipped', skip_reason = 'keine Telefonnummer' where id = r.id;
    else
      insert into public.marketing_sends (studio_id, contact_id, quarter, campaign_id)
      values (p_studio_id, r.contact_id, p_quarter, p_campaign_id)
      on conflict (studio_id, contact_id, quarter) do nothing;
      get diagnostics v_inserted = row_count;
      if v_inserted = 0 then
        update public.campaign_recipients set status = 'skipped', skip_reason = 'bereits kontaktiert in diesem Quartal' where id = r.id;
      else
        update public.campaign_recipients set status = 'sending' where id = r.id;
        v_claimed := v_claimed + 1;
        recipient_id := r.id; contact_id := r.contact_id; display_name := r.display_name;
        phone := r.phone; chatwoot_contact_id := r.chatwoot_contact_id;
        return next;
      end if;
    end if;
  end loop;
end;
$$;

-- Ergebnis eines Versands; bei Fehler wird die Quartalssperre wieder freigegeben
create or replace function public.campaign_complete_recipient(
  p_studio_id uuid, p_recipient_id uuid, p_ok boolean, p_quarter text, p_error text
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v public.campaign_recipients;
begin
  select * into v from public.campaign_recipients where id = p_recipient_id and studio_id = p_studio_id and status = 'sending' for update;
  if not found then
    return;
  end if;
  if p_ok then
    update public.campaign_recipients set status = 'sent', sent_at = now() where id = v.id;
  else
    update public.campaign_recipients set status = 'failed', skip_reason = left(p_error, 120) where id = v.id;
    delete from public.marketing_sends
     where studio_id = p_studio_id and contact_id = v.contact_id and quarter = p_quarter and campaign_id = v.campaign_id;
  end if;
end;
$$;

revoke all on function public.campaign_claim_batch(uuid, uuid, text, integer) from public, anon, authenticated;
revoke all on function public.campaign_complete_recipient(uuid, uuid, boolean, text, text) from public, anon, authenticated;
grant execute on function public.campaign_claim_batch(uuid, uuid, text, integer) to service_role;
grant execute on function public.campaign_complete_recipient(uuid, uuid, boolean, text, text) to service_role;

-- Versand von Vorlagen über Chatwoot: Neue Gespräche/Kontakte darf der Agent-Bot-Token nicht anlegen,
-- dafür wird ein Zugriffstoken eines Inbox-Nutzers (verschlüsselt) und die WhatsApp-Inbox benötigt.
alter table public.chatwoot_links
  add column whatsapp_inbox_id bigint check (whatsapp_inbox_id > 0),
  add column api_token_ciphertext text check (char_length(api_token_ciphertext) <= 1000);
grant select (whatsapp_inbox_id) on public.chatwoot_links to authenticated;
