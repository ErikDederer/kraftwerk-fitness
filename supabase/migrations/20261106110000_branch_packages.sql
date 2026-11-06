-- Aufgabe 31: Branchenpakete – reine Daten. Eine neue Branche ist ein neuer Datensatz, kein Release.
-- Inhalt der Pakete: Folgemigration *_branch_packages_seed.sql (erzeugt aus scripts/branch-packages/catalog.ts).

create table public.branch_packages (
  code text primary key check (code ~ '^[a-z][a-z0-9_]{1,39}$'),
  name text not null check (length(name) between 2 and 60),
  icon text not null default 'store',
  group_code text not null,
  group_name text not null,
  -- Suchbegriffe für die Kachelsuche (z. B. „Barbier“, „Zimmer“)
  keywords text[] not null default '{}',
  booking_model text not null check (booking_model in ('slot', 'stay', 'lead')),
  -- Wörterbuch für Oberfläche, E-Mails und Systemtexte (siehe src/domain/branches.ts → Vocabulary)
  vocabulary jsonb not null check (jsonb_typeof(vocabulary) = 'object'),
  -- Fragebogen für die Assistentin: [{ key, title, question, example }]
  questionnaire jsonb not null default '[]' check (jsonb_typeof(questionnaire) = 'array'),
  -- Standardleistungen: [{ code, name, duration_minutes, capacity? }]
  services jsonb not null default '[]' check (jsonb_typeof(services) = 'array'),
  -- Startressourcen: [{ name, kind, capacity }]
  resources jsonb not null default '[]' check (jsonb_typeof(resources) = 'array'),
  -- Standardvorlagen: { greeting, reminder, winback }
  templates jsonb not null default '{}' check (jsonb_typeof(templates) = 'object'),
  -- Kennzahlen auf „Start“: ["conversations", "ai_resolved", "bookings", …]
  kpis jsonb not null default '[]' check (jsonb_typeof(kpis) = 'array'),
  -- Für Leads: Felder der Anfrage [{ key, label, required }]
  lead_fields jsonb not null default '[]' check (jsonb_typeof(lead_fields) = 'array'),
  -- Beispielnachrichten für Testchat und Simulator
  suggestions jsonb not null default '[]' check (jsonb_typeof(suggestions) = 'array'),
  -- Funktionen des Pakets, z. B. { "membership_flow": true }
  features jsonb not null default '{}' check (jsonb_typeof(features) = 'object'),
  -- Unterseite der Landingpage (mehrere Pakete können sich eine teilen) und ihr Inhalt
  landing_slug text check (landing_slug ~ '^[a-z][a-z0-9-]{1,39}$'),
  landing jsonb check (landing is null or jsonb_typeof(landing) = 'object'),
  sort integer not null default 100,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index branch_packages_group_idx on public.branch_packages (group_code, sort);
create index branch_packages_landing_idx on public.branch_packages (landing_slug) where landing_slug is not null;

create trigger branch_packages_touch before update on public.branch_packages
  for each row execute function private.touch_updated_at();

alter table public.branch_packages enable row level security;

-- Öffentlicher Katalog (Landingpage, Registrierung): aktive Pakete lesbar, schreiben nur Service-Rolle.
create policy branch_packages_select on public.branch_packages
  for select to anon, authenticated using (active);

revoke all on public.branch_packages from anon, authenticated;
grant select on public.branch_packages to anon, authenticated;
grant all on public.branch_packages to service_role;
