-- Aufgabe 42: Modellwahl je Betrieb und Kosten je Aufruf.
-- assistant_provider: gewünschter Anbieter des Sprachmodells (leer = Standard von Tresen). Wirksam nur,
-- wenn der Anbieter serverseitig freigegeben ist – sonst gilt der Standard.
alter table public.businesses
  add column assistant_provider text check (assistant_provider is null or assistant_provider in ('anthropic', 'openai'));
comment on column public.businesses.assistant_provider is
  'Gewünschter Modellanbieter (anthropic/openai); leer = Standard. Nur freigegebene Anbieter werden verwendet.';
grant select (assistant_provider), update (assistant_provider) on public.businesses to authenticated;

-- Tokens, die aus dem Prompt-Cache gelesen wurden (Teilmenge von units) – macht Cache-Treffer sichtbar
alter table public.usage_events
  add column cached_units bigint not null default 0 check (cached_units >= 0);
comment on column public.usage_events.cached_units is 'Bei model_call: aus dem Prompt-Cache gelesene Eingabe-Tokens.';
