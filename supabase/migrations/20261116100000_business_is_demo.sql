-- Ein Supabase-Projekt für Demo und Echtbetrieb: Demo-Betriebe sind ausdrücklich gekennzeichnet.
-- Der Echtbetrieb überspringt sie in Planer und Versand, die Demo-Instanz bearbeitet nur sie.
-- Idempotent geschrieben: darf mehrfach laufen.

alter table public.businesses add column if not exists is_demo boolean not null default false;
comment on column public.businesses.is_demo is 'Fiktiver Demo-Betrieb (öffentliche Demo); wird im Echtbetrieb nie bearbeitet oder angeschrieben';
grant select (is_demo) on public.businesses to authenticated;
create index if not exists businesses_is_demo_idx on public.businesses (id) where is_demo;

-- Feste Kennungen der Demo-Betriebe (src/server/demo/seed-data.ts, branch-demos.ts)
update public.businesses set is_demo = true
 where id in (
   '6b1d6c2e-1f0a-4c55-9a51-0c9a3e7e1a01', '6b1d6c2e-1f0a-4c55-9a51-0c9a3e7e1a02',
   '6b1d6c2e-1f0a-4c55-9a51-0c9a3e7e1a11', '6b1d6c2e-1f0a-4c55-9a51-0c9a3e7e1a12',
   '6b1d6c2e-1f0a-4c55-9a51-0c9a3e7e1a13', '6b1d6c2e-1f0a-4c55-9a51-0c9a3e7e1a14'
 ) and not is_demo;

-- Das Kennzeichen ändert nur der Server (Seed); Inhaber·innen können ihren Betrieb nicht zur Demo machen
revoke update (is_demo) on public.businesses from authenticated;
