-- Aufgabe 40: Konnektor-Rahmen. Eine Zeile je Betrieb und Anbieter mit Status, verschlüsselten Zugangsdaten
-- und dem Ergebnis der letzten Synchronisierung. Geheimnisse sind für niemanden über die API lesbar.

create table public.connections (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  provider text not null check (provider ~ '^[a-z][a-z0-9_]{1,39}$'),
  status text not null default 'connected' check (status in ('connected', 'error', 'disconnected')),
  -- Zugangsdaten (Tokens, Schlüssel) als AES-256-GCM-Box; Schlüssel nur in der Server-Umgebung (APP_ENCRYPTION_KEY)
  secret_ciphertext text,
  -- Nicht geheime Angaben zur Anzeige und Zuordnung (z. B. Kontoname, Kalender-ID)
  config jsonb not null default '{}'::jsonb check (jsonb_typeof(config) = 'object' and pg_column_size(config) <= 4096),
  account_label text check (account_label is null or char_length(account_label) <= 120),
  last_sync_at timestamptz,
  -- Kurzer, verständlicher Grund ohne personenbezogene Inhalte
  last_error text check (last_error is null or char_length(last_error) <= 300),
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, provider)
);
comment on table public.connections is 'Externe Anbindungen je Betrieb (Kalender, Branchensoftware, Zahlungen …) mit Health-Status.';

create trigger touch_updated_at before update on public.connections
  for each row execute function private.touch_updated_at();

alter table public.connections enable row level security;
-- Status sehen Inhaber·in und Admin des Betriebs; geschrieben wird ausschließlich vom Server.
create policy connections_select on public.connections for select to authenticated
  using (business_id in (select private.admin_business_ids()));
revoke all on public.connections from anon, authenticated;
grant select (id, business_id, provider, status, config, account_label, last_sync_at, last_error, connected_at, updated_at)
  on public.connections to authenticated;
