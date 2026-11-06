-- Jeder Betrieb gehört zu genau einem Branchenpaket. Bestehende Betriebe waren Fitnessstudios.
alter table public.businesses
  add column branch_code text not null default 'fitness' references public.branch_packages (code) on update cascade;

create index businesses_branch_code_idx on public.businesses (branch_code);

-- Die Branche wählt die Inhaber·in bei der Registrierung; danach ändert sie nur die Service-Rolle
-- (sonst passen Ressourcen, Leistungen und Wissen nicht mehr zum Buchungsmodell).
revoke update (branch_code) on public.businesses from authenticated;

-- Leistungen kommen aus dem Branchenpaket: Codes frei (Muster statt fester Fitness-Liste),
-- Dauer bis 24 Stunden (Übernachtung/Tagesmiete).
alter table public.services drop constraint services_code_check;
alter table public.services add constraint services_code_check check (code ~ '^[a-z][a-z0-9_-]{1,39}$');
alter table public.services drop constraint services_duration_minutes_check;
alter table public.services add constraint services_duration_minutes_check check (duration_minutes between 5 and 1440);

-- Wissensthemen kommen aus dem Fragebogen des Pakets (z. B. check_in_out, deposit) statt fester Liste.
alter table public.knowledge_items drop constraint knowledge_items_key_check;
alter table public.knowledge_items add constraint knowledge_items_key_check check (key ~ '^[a-z][a-z0-9_]{1,39}$');
