-- Team einladen: Inhaber·in/Admin lädt per E-Mail ein (Rolle Team oder Admin), die Person nimmt an,
-- Inhaber·in/Admin können Mitglieder entfernen. Das Einladungs-Token liegt nur als SHA-256-Hash vor.

create table public.staff_invitations (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null references public.studios (id) on delete cascade,
  email text not null check (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 200),
  role text not null check (role in ('admin', 'staff')),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  invited_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz,
  accepted_by uuid references auth.users (id) on delete set null,
  revoked_at timestamptz
);
-- Höchstens eine offene Einladung je E-Mail und Studio
create unique index staff_invitations_open_key on public.staff_invitations (studio_id, email)
  where accepted_at is null and revoked_at is null;

alter table public.staff_invitations enable row level security;
create policy staff_invitations_select on public.staff_invitations
  for select to authenticated using ((select private.is_admin(studio_id)));
revoke all on public.staff_invitations from anon, authenticated;
-- Ohne token_hash: der Hash bleibt serverseitig
grant select (id, studio_id, email, role, invited_by, created_at, expires_at, accepted_at, revoked_at) on public.staff_invitations to authenticated;

-- Einladung anlegen (Inhaber·in/Admin). Gibt das Token einmalig zurück (für E-Mail bzw. Link).
create or replace function public.staff_invite_member(p_studio_id uuid, p_email text, p_role text)
returns table (invitation_id uuid, token text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_token text := encode(extensions.gen_random_bytes(32), 'hex');
  v_id uuid;
begin
  if not private.is_admin(p_studio_id) then
    raise exception 'nicht erlaubt' using errcode = '42501';
  end if;
  if p_role not in ('admin', 'staff') then
    raise exception 'ungültige Rolle' using errcode = '22023';
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'ungültige E-Mail' using errcode = '22023';
  end if;
  perform 1 from public.staff_memberships m join auth.users u on u.id = m.user_id
   where m.studio_id = p_studio_id and lower(u.email) = v_email;
  if found then
    raise exception 'bereits im Team' using errcode = '23505';
  end if;
  -- Eine erneute Einladung ersetzt die offene
  update public.staff_invitations set revoked_at = now()
   where studio_id = p_studio_id and email = v_email and accepted_at is null and revoked_at is null;
  insert into public.staff_invitations (studio_id, email, role, token_hash, invited_by)
  values (p_studio_id, v_email, p_role, encode(extensions.digest(v_token, 'sha256'), 'hex'), (select auth.uid()))
  returning id into v_id;
  perform private.audit(p_studio_id, 'staff', 'team.invited', 'invitation', v_id, jsonb_build_object('role', p_role));
  return query select v_id, v_token;
end;
$$;
revoke all on function public.staff_invite_member(uuid, text, text) from public, anon;
grant execute on function public.staff_invite_member(uuid, text, text) to authenticated;

-- Einladung zurückziehen
create or replace function public.staff_revoke_invitation(p_invitation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.staff_invitations;
begin
  select * into v from public.staff_invitations where id = p_invitation_id for update;
  if not found or not private.is_admin(v.studio_id) then
    raise exception 'nicht gefunden' using errcode = '42501';
  end if;
  if v.accepted_at is null and v.revoked_at is null then
    update public.staff_invitations set revoked_at = now() where id = v.id;
    perform private.audit(v.studio_id, 'staff', 'team.invitation_revoked', 'invitation', v.id);
  end if;
end;
$$;
revoke all on function public.staff_revoke_invitation(uuid) from public, anon;
grant execute on function public.staff_revoke_invitation(uuid) to authenticated;

-- Vorschau für die Einladungsseite (auch ohne Anmeldung): Studio, E-Mail, Rolle, Zustand
create or replace function public.staff_invitation_preview(p_token text)
returns table (studio_name text, email text, role text, state text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v public.staff_invitations;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    return;
  end if;
  select * into v from public.staff_invitations i where i.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex');
  if not found then
    return;
  end if;
  return query
    select s.name, v.email, v.role,
           case when v.accepted_at is not null then 'accepted'
                when v.revoked_at is not null then 'revoked'
                when v.expires_at < now() then 'expired'
                else 'open' end
      from public.studios s where s.id = v.studio_id;
end;
$$;
revoke all on function public.staff_invitation_preview(text) from public;
grant execute on function public.staff_invitation_preview(text) to anon, authenticated;

-- Einladung annehmen: nur mit der eingeladenen E-Mail-Adresse
create or replace function public.accept_staff_invitation(p_token text, p_display_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.staff_invitations;
  v_uid uuid := (select auth.uid());
  v_email text;
  v_name text := left(btrim(coalesce(p_display_name, '')), 80);
begin
  if v_uid is null then
    raise exception 'nicht angemeldet' using errcode = '42501';
  end if;
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    raise exception 'Einladung ungültig' using errcode = '22023';
  end if;
  select * into v from public.staff_invitations i
   where i.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') for update;
  if not found or v.revoked_at is not null or v.accepted_at is not null or v.expires_at < now() then
    raise exception 'Einladung ungültig' using errcode = '22023';
  end if;
  select lower(u.email) into v_email from auth.users u where u.id = v_uid;
  if v_email is distinct from v.email then
    raise exception 'Einladung gilt für eine andere E-Mail-Adresse' using errcode = '42501';
  end if;
  if char_length(v_name) < 1 then
    v_name := split_part(v.email, '@', 1);
  end if;
  insert into public.staff_memberships (studio_id, user_id, role, display_name)
  values (v.studio_id, v_uid, v.role, v_name)
  on conflict (studio_id, user_id) do nothing;
  update public.staff_invitations set accepted_at = now(), accepted_by = v_uid where id = v.id;
  insert into public.audit_events (studio_id, actor_type, actor_user_id, action, entity_type, entity_id, details)
  values (v.studio_id, 'staff', v_uid, 'team.joined', 'invitation', v.id, jsonb_build_object('role', v.role));
  return v.studio_id;
end;
$$;
revoke all on function public.accept_staff_invitation(text, text) from public, anon;
grant execute on function public.accept_staff_invitation(text, text) to authenticated;

-- Mitglied entfernen (nicht die Inhaberin, nicht sich selbst). Übernommene Gespräche gehen zurück ans Team.
create or replace function public.staff_remove_member(p_studio_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.staff_memberships;
begin
  if not private.is_admin(p_studio_id) then
    raise exception 'nicht erlaubt' using errcode = '42501';
  end if;
  select * into v from public.staff_memberships m where m.studio_id = p_studio_id and m.user_id = p_user_id for update;
  if not found then
    raise exception 'nicht gefunden' using errcode = 'P0002';
  end if;
  if v.role = 'owner' then
    raise exception 'Die Inhaberin bzw. der Inhaber kann nicht entfernt werden' using errcode = '42501';
  end if;
  if p_user_id = (select auth.uid()) then
    raise exception 'Du kannst dich nicht selbst entfernen' using errcode = '42501';
  end if;
  update public.conversations c
     set status = 'team_required', assigned_user_id = null, handoff_reason = 'Teammitglied entfernt – bitte übernehmen'
   where c.studio_id = p_studio_id and c.assigned_user_id = p_user_id and c.status = 'team_active';
  update public.conversations c set assigned_user_id = null
   where c.studio_id = p_studio_id and c.assigned_user_id = p_user_id;
  delete from public.staff_memberships where id = v.id;
  perform private.audit(p_studio_id, 'staff', 'team.removed', 'membership', v.id, jsonb_build_object('role', v.role));
end;
$$;
revoke all on function public.staff_remove_member(uuid, uuid) from public, anon;
grant execute on function public.staff_remove_member(uuid, uuid) to authenticated;

-- Für die Annahme ohne Anmeldung (nur Service-Rolle): Gibt es schon ein Konto zur eingeladenen E-Mail?
create or replace function public.staff_invitation_account(p_token text)
returns table (email text, user_id uuid, has_signed_in boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select i.email, u.id, (u.last_sign_in_at is not null)
    from public.staff_invitations i
    left join auth.users u on lower(u.email) = i.email
   where p_token ~ '^[0-9a-f]{64}$'
     and i.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
     and i.accepted_at is null and i.revoked_at is null and i.expires_at > now();
$$;
revoke all on function public.staff_invitation_account(text) from public, anon, authenticated;
grant execute on function public.staff_invitation_account(text) to service_role;
