-- Aufgabe 63: Anzahlungen für Buchungen über Stripe Connect. Der Betrieb ist Händler (eigenes Stripe-Konto,
-- Direktzahlungen); Tresen ist nur Plattform und hält nie fremdes Geld.
-- Ablauf: Buchung wird sofort reserviert, der Kundin geht ein Zahlungslink zu. Kommt die Anzahlung nicht
-- rechtzeitig, gibt der Server den Termin wieder frei. Idempotent geschrieben: darf mehrfach laufen.

-- Stripe-Konto des Betriebs (Kennung ist kein Geheimnis; Zugriff trotzdem nur Leitung)
alter table public.businesses
  add column if not exists stripe_account_id text check (stripe_account_id is null or stripe_account_id ~ '^acct_[A-Za-z0-9]{6,64}$'),
  add column if not exists stripe_account_status text not null default 'none'
    check (stripe_account_status in ('none', 'onboarding', 'restricted', 'active')),
  add column if not exists stripe_account_checked_at timestamptz,
  add column if not exists deposit_hold_minutes integer not null default 120 check (deposit_hold_minutes between 30 and 1440);
create unique index if not exists businesses_stripe_account_idx on public.businesses (stripe_account_id) where stripe_account_id is not null;
grant select (stripe_account_status, deposit_hold_minutes) on public.businesses to authenticated;

-- Anzahlung je Leistung (leer/0 = keine)
alter table public.services
  add column if not exists deposit_cents integer check (deposit_cents is null or deposit_cents between 0 and 500000);
grant select (deposit_cents) on public.services to authenticated;

create table if not exists public.booking_deposits (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  booking_id uuid not null references public.bookings (id) on delete cascade,
  amount_cents integer not null check (amount_cents between 50 and 500000),
  currency text not null default 'eur' check (currency = 'eur'),
  status text not null default 'open' check (status in ('open', 'paid', 'expired', 'paid_late', 'cancelled')),
  stripe_account_id text not null,
  checkout_session_id text check (checkout_session_id is null or checkout_session_id ~ '^cs_[A-Za-z0-9_]{6,200}$'),
  payment_intent_id text,
  expires_at timestamptz not null,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (booking_id)
);
comment on table public.booking_deposits is 'Anzahlung zu einer Buchung (Direktzahlung auf das Stripe-Konto des Betriebs).';
create index if not exists booking_deposits_open_idx on public.booking_deposits (expires_at) where status = 'open';
create index if not exists booking_deposits_business_idx on public.booking_deposits (business_id, created_at desc);
create unique index if not exists booking_deposits_session_idx on public.booking_deposits (checkout_session_id) where checkout_session_id is not null;
drop trigger if exists touch_updated_at on public.booking_deposits;
create trigger touch_updated_at before update on public.booking_deposits
  for each row execute function private.touch_updated_at();

alter table public.booking_deposits enable row level security;
drop policy if exists booking_deposits_select on public.booking_deposits;
create policy booking_deposits_select on public.booking_deposits for select to authenticated
  using (business_id in (select private.member_business_ids()));
revoke all on public.booking_deposits from anon, authenticated;
grant select on public.booking_deposits to authenticated;

/*
 * Zahlung eingegangen (Stripe-Webhook des verbundenen Kontos). Idempotent. Konto und Sitzung müssen passen.
 * War die Frist schon abgelaufen und der Termin freigegeben, wird die Zahlung als „zu spät“ vermerkt –
 * das Team entscheidet über Erstattung oder neuen Termin (Hinweis im Gespräch).
 */
create or replace function public.record_deposit_paid(p_account_id text, p_session_id text, p_payment_intent_id text, p_paid_at timestamptz)
returns text
language plpgsql
set search_path = ''
as $$
declare
  d public.booking_deposits;
begin
  select * into d from public.booking_deposits where checkout_session_id = p_session_id for update;
  if not found then return 'unknown'; end if;
  if d.stripe_account_id <> p_account_id then return 'account_mismatch'; end if;
  if d.status in ('paid', 'paid_late') then return 'already'; end if;
  if d.status = 'open' then
    update public.booking_deposits set status = 'paid', paid_at = p_paid_at, payment_intent_id = p_payment_intent_id where id = d.id;
    insert into public.audit_events (business_id, actor_type, action, entity_type, entity_id, details)
    values (d.business_id, 'system', 'booking.deposit_paid', 'booking', d.booking_id, jsonb_build_object('amount_cents', d.amount_cents));
    return 'paid';
  end if;
  update public.booking_deposits set status = 'paid_late', paid_at = p_paid_at, payment_intent_id = p_payment_intent_id where id = d.id;
  insert into public.audit_events (business_id, actor_type, action, entity_type, entity_id, details)
  values (d.business_id, 'system', 'booking.deposit_paid_late', 'booking', d.booking_id, jsonb_build_object('amount_cents', d.amount_cents));
  return 'paid_late';
end;
$$;
revoke all on function public.record_deposit_paid(text, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.record_deposit_paid(text, text, text, timestamptz) to service_role;

/* Frist abgelaufen: Anzahlung verfällt, Termin wird freigegeben – atomar, nur wenn noch offen. */
create or replace function public.expire_booking_deposit(p_deposit_id uuid, p_now timestamptz)
returns table (outcome text, booking_id uuid, conversation_id uuid, contact_id uuid, business_id uuid)
language plpgsql
set search_path = ''
as $$
#variable_conflict use_column
declare
  d public.booking_deposits;
  b public.bookings;
begin
  select * into d from public.booking_deposits where id = p_deposit_id for update;
  if not found or d.status <> 'open' or d.expires_at > p_now then
    return query select 'not_due'::text, null::uuid, null::uuid, null::uuid, null::uuid; return;
  end if;
  update public.booking_deposits set status = 'expired' where id = d.id;
  select * into b from public.bookings where id = d.booking_id for update;
  if found and b.status = 'confirmed' then
    update public.bookings set status = 'cancelled', cancelled_at = p_now where id = b.id;
  end if;
  insert into public.audit_events (business_id, actor_type, action, entity_type, entity_id, details)
  values (d.business_id, 'system', 'booking.deposit_expired', 'booking', d.booking_id, jsonb_build_object('amount_cents', d.amount_cents));
  return query select 'expired'::text, d.booking_id, b.conversation_id, b.contact_id, d.business_id;
end;
$$;
revoke all on function public.expire_booking_deposit(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.expire_booking_deposit(uuid, timestamptz) to service_role;

-- Sagt die Kundin oder das Team eine Buchung ab, ist eine noch offene Anzahlung hinfällig
create or replace function private.cancel_open_deposit()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'cancelled' and old.status = 'confirmed' then
    update public.booking_deposits set status = 'cancelled' where booking_id = new.id and status = 'open';
  end if;
  return new;
end;
$$;
drop trigger if exists cancel_open_deposit on public.bookings;
create trigger cancel_open_deposit after update of status on public.bookings
  for each row execute function private.cancel_open_deposit();

-- Ereignisse der verbundenen Konten werden getrennt von denen der Plattform dedupliziert
alter table public.inbound_events drop constraint if exists inbound_events_provider_check;
alter table public.inbound_events add constraint inbound_events_provider_check
  check (provider in ('whatsapp', 'membership', 'simulator', 'chatwoot', 'stripe', 'stripe_connect'));
