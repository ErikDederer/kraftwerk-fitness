-- Aufgabe 59: Zwei-Faktor-Anmeldung (TOTP über Supabase Auth). Wer einen bestätigten zweiten Faktor hat,
-- erreicht Betriebsdaten nur mit einer Sitzung, die ihn auch benutzt hat (aal2) – durchgesetzt an der einen
-- Stelle, über die alle Richtlinien die Zugehörigkeit prüfen. Ein gestohlenes Passwort allein genügt dann nicht.
-- Idempotent geschrieben: darf mehrfach laufen (z. B. von Hand eingespielt in der öffentlichen Demo).

create or replace function private.session_ok()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select auth.jwt()) ->> 'aal', 'aal1') = 'aal2'
      or not exists (select 1 from auth.mfa_factors f where f.user_id = (select auth.uid()) and f.status = 'verified');
$$;
revoke all on function private.session_ok() from public, anon;
grant execute on function private.session_ok() to authenticated;

create or replace function private.member_business_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.business_id from public.staff_memberships m
  where m.user_id = (select auth.uid()) and m.role = any (array['owner', 'admin', 'staff'])
    and (select private.session_ok());
$$;

create or replace function private.admin_business_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.business_id from public.staff_memberships m
  where m.user_id = (select auth.uid()) and m.role = any (array['owner', 'admin'])
    and (select private.session_ok());
$$;

create or replace function private.has_role(p_business_id uuid, p_roles text[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.staff_memberships m
    where m.business_id = p_business_id
      and m.user_id = (select auth.uid())
      and m.role = any (p_roles)
  ) and (select private.session_ok());
$$;
