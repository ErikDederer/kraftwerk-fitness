-- Jeder Betrieb gehört zu genau einem Branchenpaket. Bestehende Betriebe waren Fitnessstudios.
alter table public.businesses
  add column branch_code text not null default 'fitness' references public.branch_packages (code) on update cascade;

create index businesses_branch_code_idx on public.businesses (branch_code);

-- Die Branche wählt die Inhaber·in bei der Registrierung; danach ändert sie nur die Service-Rolle
-- (sonst passen Ressourcen, Leistungen und Wissen nicht mehr zum Buchungsmodell).
revoke update (branch_code) on public.businesses from authenticated;
