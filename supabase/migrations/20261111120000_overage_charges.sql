-- Aufgabe 43: Verbrauchsabrechnung über Budget (Regel „nach Verbrauch“).
-- Je Betrieb und Monat höchstens eine Rechnungsposition bei Stripe – die Eindeutigkeit liegt hier in der Datenbank,
-- nicht nur im (24 Stunden gültigen) Idempotenzschlüssel von Stripe.

create table public.overage_charges (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  -- Abrechnungsmonat in Europe/Berlin, z. B. 2026-10
  period text not null check (period ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  spent_cents integer not null check (spent_cents >= 0),
  included_cents integer not null check (included_cents >= 0),
  amount_cents integer not null check (amount_cents > 0),
  status text not null default 'pending' check (status in ('pending', 'invoiced', 'failed')),
  stripe_invoice_item_id text,
  last_error text check (last_error is null or char_length(last_error) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, period)
);
comment on table public.overage_charges is 'Mehrverbrauch über dem inklusiven Budget je Betrieb und Monat; wird als Rechnungsposition an Stripe übergeben.';

create trigger touch_updated_at before update on public.overage_charges
  for each row execute function private.touch_updated_at();

alter table public.overage_charges enable row level security;
-- Abrechnungsdaten sehen Inhaber·in und Admin; geschrieben wird nur vom Server.
create policy overage_charges_select on public.overage_charges for select to authenticated
  using (business_id in (select private.admin_business_ids()));
revoke all on public.overage_charges from anon, authenticated;
grant select on public.overage_charges to authenticated;

-- Verbrauch (EUR) eines Betriebs in einem abgeschlossenen Zeitraum [von, bis)
create function public.usage_cost_between(p_business_id uuid, p_from timestamptz, p_to timestamptz)
returns numeric
language sql
stable
set search_path = ''
as $$
  select coalesce(sum(u.cost_eur), 0) from public.usage_events u
   where u.business_id = p_business_id and u.created_at >= p_from and u.created_at < p_to;
$$;
revoke all on function public.usage_cost_between(uuid, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.usage_cost_between(uuid, timestamptz, timestamptz) to service_role;
