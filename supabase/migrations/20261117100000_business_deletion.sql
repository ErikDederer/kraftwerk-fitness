-- Betrieb löschen mit 30 Tagen Frist (Einstellungen → Daten & Konto, nur Inhaber·in).
-- Die Zeile bleibt nach dem Löschen erhalten (kein Fremdschlüssel auf businesses): Nachweis, wer wann gelöscht hat.
-- Idempotent geschrieben: darf mehrfach laufen.

create table if not exists public.business_deletions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  business_name text not null,
  requested_by uuid,
  requested_at timestamptz not null default now(),
  purge_after timestamptz not null,
  cancelled_at timestamptz,
  cancelled_by uuid,
  purged_at timestamptz,
  deleted_user_count integer,
  check (purge_after > requested_at)
);
comment on table public.business_deletions is 'Löschaufträge für Betriebe (30 Tage Frist); bleibt nach dem Löschen als Nachweis erhalten, ohne Inhalte';

-- Höchstens ein offener Auftrag je Betrieb
create unique index if not exists business_deletions_open_idx on public.business_deletions (business_id) where cancelled_at is null and purged_at is null;
create index if not exists business_deletions_due_idx on public.business_deletions (purge_after) where cancelled_at is null and purged_at is null;

alter table public.business_deletions enable row level security;
-- Lesen: das Team des Betriebs (Hinweis „wird gelöscht am …“); schreiben nur der Server
drop policy if exists business_deletions_select on public.business_deletions;
create policy business_deletions_select on public.business_deletions
  for select to authenticated
  using (business_id in (select private.member_business_ids()));
revoke insert, update, delete on public.business_deletions from authenticated, anon;
grant select on public.business_deletions to authenticated;

-- E-Mail-Adresse ändern: Die App löst die Änderung erst ein, wenn BEIDE Links (bisherige und neue Adresse)
-- geöffnet wurden. Supabase selbst übernimmt sie bei Links mit token_hash schon beim ersten bestätigten Link.
-- Die Links tragen die in auth.users gespeicherten Hashes – daran erkennt die Funktion, zu welcher Adresse ein Link gehört.
create table if not exists private.email_change_confirmations (
  user_id uuid not null,
  token_hash text not null,
  kind text not null check (kind in ('current', 'new')),
  confirmed_at timestamptz not null default now(),
  primary key (user_id, token_hash)
);

create or replace function public.confirm_email_change_step(p_token_hash text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_current text;
  v_new text;
  v_kind text;
  v_has_current boolean;
  v_has_new boolean;
begin
  if p_token_hash is null or length(p_token_hash) < 20 then
    return jsonb_build_object('status', 'invalid');
  end if;
  select u.id, nullif(u.email_change_token_current, ''), nullif(u.email_change_token_new, '')
    into v_user_id, v_current, v_new
    from auth.users u
   where u.email_change_token_current = p_token_hash or u.email_change_token_new = p_token_hash
   limit 1;
  if v_user_id is null then
    return jsonb_build_object('status', 'invalid');
  end if;
  v_kind := case when v_current = p_token_hash then 'current' else 'new' end;
  -- Bestätigungen einer früheren, abgebrochenen Änderung zählen nicht
  delete from private.email_change_confirmations c
   where c.user_id = v_user_id and c.token_hash is distinct from v_current and c.token_hash is distinct from v_new;
  insert into private.email_change_confirmations (user_id, token_hash, kind) values (v_user_id, p_token_hash, v_kind)
  on conflict do nothing;
  select coalesce(bool_or(c.kind = 'current'), false), coalesce(bool_or(c.kind = 'new'), false)
    into v_has_current, v_has_new
    from private.email_change_confirmations c
   where c.user_id = v_user_id;
  -- Ohne bisherige Adresse (kein „current“-Link) genügt die neue
  if v_has_new and (v_has_current or v_current is null) then
    delete from private.email_change_confirmations c where c.user_id = v_user_id;
    return jsonb_build_object('status', 'complete', 'token_hash', v_new);
  end if;
  return jsonb_build_object('status', 'partial', 'kind', v_kind);
end;
$$;
comment on function public.confirm_email_change_step(text) is 'Doppelte Bestätigung beim Ändern der E-Mail: complete erst, wenn beide Links geöffnet wurden (nur Server)';
revoke all on function public.confirm_email_change_step(text) from public, anon, authenticated;
grant execute on function public.confirm_email_change_step(text) to service_role;
