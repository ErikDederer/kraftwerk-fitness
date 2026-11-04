-- Tool-Layer & MCP
--   * studios.crm_provider: Auswahl des CRM-Adapters (internal | magicline)
--   * mcp_tokens: Zugangstoken für den MCP-Endpunkt (/api/mcp), je Studio, nur als SHA-256-Hash

alter table public.studios
  add column crm_provider text not null default 'internal' check (crm_provider in ('internal', 'magicline'));
grant update (crm_provider) on public.studios to authenticated;

create table public.mcp_tokens (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null references public.studios (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  -- read: nur lesende Werkzeuge; write: zusätzlich Antworten, Labels, Übergaben, Buchungen, Abmeldungen
  scopes text[] not null default array['read'] check (scopes <@ array['read', 'write'] and cardinality(scopes) between 1 and 2),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
create index on public.mcp_tokens (studio_id);
create trigger forbid_studio_change before update on public.mcp_tokens
  for each row execute function private.forbid_studio_change();

alter table public.mcp_tokens enable row level security;
create policy mcp_tokens_select on public.mcp_tokens
  for select to authenticated using ((select private.is_admin(studio_id)));
revoke all on public.mcp_tokens from anon, authenticated;
-- Hash ist für Nutzer nicht lesbar; Anlegen/Widerruf nur serverseitig nach Rollenprüfung
grant select (id, studio_id, name, scopes, created_by, created_at, last_used_at, revoked_at) on public.mcp_tokens to authenticated;

-- Reihenfolge von Nachrichten innerhalb einer Transaktion (z. B. Systemhinweis + Team-Antwort)
-- deterministisch halten: now() ist pro Transaktion konstant, clock_timestamp() nicht.
alter table public.messages alter column created_at set default clock_timestamp();
