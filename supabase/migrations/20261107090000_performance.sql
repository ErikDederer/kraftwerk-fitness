-- Aufgabe 32: Performance für große Datenmengen.
-- Keyset-Pagination (created_at, id), Trigramm-Suche, vorberechnete Felder statt Nachschlagen in messages,
-- eine Aggregations-RPC für die Kennzahlen auf „Start“, Realtime-Publikation für Live-Updates.

create extension if not exists pg_trgm with schema extensions;

-- ─── Indizes: jede Liste nach business_id + Sortierung (inkl. id als eindeutiger Tiebreaker) ───
drop index if exists public.messages_conversation_id_created_at_idx;
create index messages_conversation_keyset_idx on public.messages (conversation_id, created_at desc, id desc);
create index messages_business_role_created_idx on public.messages (business_id, role, created_at desc);

drop index if exists public.conversations_business_id_last_message_at_idx;
create index conversations_business_keyset_idx on public.conversations (business_id, last_message_at desc, id desc);
create index conversations_business_status_keyset_idx on public.conversations (business_id, status, last_message_at desc, id desc);
create index conversations_business_created_idx on public.conversations (business_id, created_at desc);
create index conversations_contact_idx on public.conversations (contact_id);

create index contacts_business_keyset_idx on public.contacts (business_id, created_at desc, id desc);
create index contacts_business_lifecycle_keyset_idx on public.contacts (business_id, lifecycle, created_at desc, id desc);
-- Suche über Name und Telefon mit EINEM Trigramm-Index (eine Bedingung statt OR über zwei Spalten)
alter table public.contacts
  add column search_text text generated always as (lower(display_name) || ' ' || coalesce(phone, '')) stored;
create index contacts_search_trgm_idx on public.contacts using gin (search_text extensions.gin_trgm_ops);

create index membership_flows_business_status_idx on public.membership_flows (business_id, status, completed_at desc);
create index appointments_business_created_idx on public.appointments (business_id, created_at desc) where status = 'confirmed' and not is_test;
create index campaign_recipients_keyset_idx on public.campaign_recipients (campaign_id, created_at desc, id desc);
create index campaign_recipients_business_sent_idx on public.campaign_recipients (business_id, sent_at desc) where status = 'sent';

-- ─── Vorberechnet: letzte Nachricht und erste Rolle je Gespräch ───
-- Die Gesprächsliste muss dadurch nicht mehr in messages nachschlagen (bisher bis zu 600 Zeilen je Aufruf).
alter table public.conversations
  add column last_message_preview text not null default '',
  add column last_message_role text not null default '',
  add column first_message_role text;

create or replace function private.refresh_conversation_preview(p_conversation_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.conversations c
  set last_message_preview = coalesce(m.preview, ''),
      last_message_role = coalesce(m.role_label, '')
  from (
    select left(x.body, 160) as preview,
           case when x.meta ->> 'kind' = 'campaign' then 'campaign' else x.role end as role_label
    from public.messages x
    where x.conversation_id = p_conversation_id and x.role <> 'system'
    order by x.created_at desc, x.id desc
    limit 1
  ) m
  where c.id = p_conversation_id;
  -- ohne Nachricht (z. B. nach Löschung) leeren
  update public.conversations c
  set last_message_preview = '', last_message_role = ''
  where c.id = p_conversation_id
    and not exists (select 1 from public.messages x where x.conversation_id = p_conversation_id and x.role <> 'system');
$$;

create or replace function private.track_conversation_preview()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.role <> 'system' then
      update public.conversations
      set last_message_preview = left(new.body, 160),
          last_message_role = case when new.meta ->> 'kind' = 'campaign' then 'campaign' else new.role end,
          first_message_role = coalesce(first_message_role, new.role)
      where id = new.conversation_id;
    end if;
    return null;
  end if;
  -- Änderung (z. B. Anonymisierung) oder Löschung: Vorschau neu berechnen, damit keine alten Inhalte stehen bleiben
  perform private.refresh_conversation_preview(coalesce(new.conversation_id, old.conversation_id));
  return null;
end;
$$;

revoke all on function private.refresh_conversation_preview(uuid) from public, anon, authenticated;
revoke all on function private.track_conversation_preview() from public, anon, authenticated;

create trigger messages_track_preview
  after insert or update of body, role, meta or delete on public.messages
  for each row execute function private.track_conversation_preview();

-- Bestand nachtragen
update public.conversations c
set last_message_preview = coalesce(m.preview, ''),
    last_message_role = coalesce(m.role_label, '')
from (
  select distinct on (x.conversation_id) x.conversation_id, left(x.body, 160) as preview,
         case when x.meta ->> 'kind' = 'campaign' then 'campaign' else x.role end as role_label
  from public.messages x
  where x.role <> 'system'
  order by x.conversation_id, x.created_at desc, x.id desc
) m
where m.conversation_id = c.id;

update public.conversations c
set first_message_role = f.role
from (
  select distinct on (x.conversation_id) x.conversation_id, x.role
  from public.messages x
  where x.role in ('customer', 'assistant', 'staff')
  order by x.conversation_id, x.created_at, x.id
) f
where f.conversation_id = c.id;

-- ─── Keyset-Seite eines Verlaufs (neueste zuerst). security invoker: RLS gilt wie bei direkten Abfragen ───
create or replace function public.messages_page(
  p_conversation_id uuid,
  p_before_created_at timestamptz default null,
  p_before_id uuid default null,
  p_limit integer default 50
)
returns setof public.messages
language sql
stable
security invoker
set search_path = ''
as $$
  select m.*
  from public.messages m
  where m.conversation_id = p_conversation_id
    and (p_before_created_at is null or (m.created_at, m.id) < (p_before_created_at, coalesce(p_before_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)))
  order by m.created_at desc, m.id desc
  limit least(greatest(coalesce(p_limit, 50), 1), 200);
$$;

-- Neuere Nachrichten nach einem Cursor (für Live-Updates), älteste zuerst
create or replace function public.messages_after(
  p_conversation_id uuid,
  p_after_created_at timestamptz,
  p_after_id uuid,
  p_limit integer default 100
)
returns setof public.messages
language sql
stable
security invoker
set search_path = ''
as $$
  select m.*
  from public.messages m
  where m.conversation_id = p_conversation_id
    and (m.created_at, m.id) > (p_after_created_at, p_after_id)
  order by m.created_at, m.id
  limit least(greatest(coalesce(p_limit, 100), 1), 200);
$$;

revoke all on function public.messages_page(uuid, timestamptz, uuid, integer) from public, anon;
revoke all on function public.messages_after(uuid, timestamptz, uuid, integer) from public, anon;
grant execute on function public.messages_page(uuid, timestamptz, uuid, integer) to authenticated, service_role;
grant execute on function public.messages_after(uuid, timestamptz, uuid, integer) to authenticated, service_role;

-- ─── Kennzahlen „Start“: alle Zähler in einer Abfrage (security invoker → RLS) ───
create or replace function public.overview_counts(
  p_business_id uuid,
  p_since7 timestamptz,
  p_since30 timestamptz,
  p_since_month timestamptz,
  p_intro_service text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  -- Berechtigung einmal prüfen statt RLS je Zeile (Zählungen über tausende Zeilen)
  if coalesce(auth.role(), '') <> 'service_role' and not private.is_member(p_business_id) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'new_conversations_7', (select count(*) from public.conversations where business_id = p_business_id and created_at >= p_since7),
    'waiting', (select count(*) from public.conversations where business_id = p_business_id and status = 'team_required'),
    'team_active', (select count(*) from public.conversations where business_id = p_business_id and status = 'team_active'),
    'intro_booked_7', (select count(*) from public.appointments a join public.services s on s.id = a.service_id
                        where a.business_id = p_business_id and a.status = 'confirmed' and not a.is_test
                          and a.created_at >= p_since7 and (p_intro_service is null or s.code = p_intro_service)),
    'booked_7', (select count(*) from public.appointments where business_id = p_business_id and status = 'confirmed' and not is_test and created_at >= p_since7),
    'completed_30', (select count(*) from public.membership_flows where business_id = p_business_id and status = 'completed' and completed_at >= p_since30),
    'handoffs_30', (select count(*) from public.messages where business_id = p_business_id and role = 'system' and created_at >= p_since30 and body like 'An das Team übergeben:%'),
    'conversations_30', (select count(*) from public.conversations where business_id = p_business_id and created_at >= p_since30),
    'replies_30', (select count(*) from public.messages where business_id = p_business_id and role = 'assistant' and created_at >= p_since30),
    'campaign_sends_30', (select count(*) from public.campaign_recipients where business_id = p_business_id and status = 'sent' and sent_at >= p_since30),
    'month_replies', (select count(*) from public.messages where business_id = p_business_id and role = 'assistant' and created_at >= p_since_month),
    'month_templates', (select coalesce(sum(units), 0) from public.usage_events where business_id = p_business_id and kind = 'whatsapp_template' and created_at >= p_since_month),
    -- Gespräche dieses Monats je Kanal und ob die Kundin zuerst schrieb (Service-Fenster) – aus first_message_role
    'month_channels', (select coalesce(jsonb_agg(jsonb_build_object('channel', channel, 'first', first_message_role, 'n', n)), '[]'::jsonb)
                       from (select channel, first_message_role, count(*) as n from public.conversations
                             where business_id = p_business_id and created_at >= p_since_month
                             group by channel, first_message_role) t),
    'usage_30', (select coalesce(jsonb_object_agg(kind, jsonb_build_object('n', n, 'units', units)), '{}'::jsonb)
                 from (select kind, count(*) as n, coalesce(sum(units), 0) as units from public.usage_events
                       where business_id = p_business_id and created_at >= p_since30 group by kind) u)
  );
end;
$$;

revoke all on function public.overview_counts(uuid, timestamptz, timestamptz, timestamptz, text) from public, anon;
grant execute on function public.overview_counts(uuid, timestamptz, timestamptz, timestamptz, text) to authenticated, service_role;


-- ─── Zähler der Kontaktfilter in einer Abfrage (gleiche Prüfung wie oben) ───
create or replace function public.contact_counts(p_business_id uuid, p_q text default null, p_completed_since timestamptz default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  term text := nullif(lower(trim(coalesce(p_q, ''))), '');
begin
  if coalesce(auth.role(), '') <> 'service_role' and not private.is_member(p_business_id) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  return (
    select jsonb_build_object(
      'all', count(*),
      'lead', count(*) filter (where c.lifecycle = 'lead' and c.anonymized_at is null),
      'member', count(*) filter (where c.lifecycle = 'member' and c.anonymized_at is null),
      'sent', count(*) filter (where f.status = 'sent'),
      'unknown', count(*) filter (where f.status = 'unknown'),
      'completed', count(*) filter (where f.status = 'completed' and (p_completed_since is null or f.completed_at >= p_completed_since))
    )
    from public.contacts c
    left join public.membership_flows f on f.business_id = c.business_id and f.contact_id = c.id
    where c.business_id = p_business_id
      and (term is null or c.search_text like '%' || replace(replace(term, '%', ''), '_', '') || '%')
  );
end;
$$;

revoke all on function public.contact_counts(uuid, text, timestamptz) from public, anon;
grant execute on function public.contact_counts(uuid, text, timestamptz) to authenticated, service_role;

create index usage_events_business_kind_created_idx on public.usage_events (business_id, kind, created_at desc);

-- ─── Realtime: Live-Updates für Verlauf und Gesprächsliste (serverseitig abonniert, siehe /api/live) ───
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'messages') then
      alter publication supabase_realtime add table public.messages;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'conversations') then
      alter publication supabase_realtime add table public.conversations;
    end if;
  end if;
end $$;

-- ─── RLS ohne Funktionsaufruf je Zeile ───
-- Bisher: ( SELECT private.is_member(t.business_id) ) – hängt von der Zeile ab und wird daher für jede Zeile
-- ausgewertet (10.000 Kontakte = 10.000 Aufrufe). Neu: business_id IN (SELECT private.member_business_ids()) –
-- die Menge der eigenen Betriebe wird einmal je Abfrage ermittelt (gehashter Subplan), die Prüfung je Zeile ist
-- ein Hash-Lookup. Semantik identisch zu has_role (gleiche Rollen, gleiche Quelle staff_memberships).
create or replace function private.member_business_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.business_id from public.staff_memberships m
  where m.user_id = (select auth.uid()) and m.role = any (array['owner', 'admin', 'staff']);
$$;

create or replace function private.admin_business_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.business_id from public.staff_memberships m
  where m.user_id = (select auth.uid()) and m.role = any (array['owner', 'admin']);
$$;

revoke all on function private.member_business_ids() from public, anon;
revoke all on function private.admin_business_ids() from public, anon;
grant execute on function private.member_business_ids() to authenticated, service_role;
grant execute on function private.admin_business_ids() to authenticated, service_role;

do $$
declare
  r record;
  q text;
  c text;
  rewrite text := '\(\s*SELECT private\.is_(member|admin)\(([a-z_]+\.[a-z_]+)\) AS is_(member|admin)\)';
begin
  for r in
    select schemaname, tablename, policyname, qual, with_check from pg_policies
    where schemaname = 'public' and (qual ~ 'private\.is_(member|admin)\(' or with_check ~ 'private\.is_(member|admin)\(')
  loop
    q := regexp_replace(r.qual, rewrite, '(\2 IN ( SELECT private.\1_business_ids()))', 'g');
    c := regexp_replace(r.with_check, rewrite, '(\2 IN ( SELECT private.\1_business_ids()))', 'g');
    if q is not null and c is not null then
      execute format('alter policy %I on %I.%I using (%s) with check (%s)', r.policyname, r.schemaname, r.tablename, q, c);
    elsif q is not null then
      execute format('alter policy %I on %I.%I using (%s)', r.policyname, r.schemaname, r.tablename, q);
    else
      execute format('alter policy %I on %I.%I with check (%s)', r.policyname, r.schemaname, r.tablename, c);
    end if;
  end loop;

  if exists (select 1 from pg_policies where schemaname = 'public' and (qual ~ 'private\.is_(member|admin)\(' or with_check ~ 'private\.is_(member|admin)\(')) then
    raise exception 'Nicht alle Richtlinien wurden umgestellt';
  end if;
end $$;

-- ─── Weitere Aggregationen statt zehntausender Zeilen im App-Server ───
-- Nutzung (Budget) je Art im Zeitraum
create or replace function public.usage_summary(p_business_id uuid, p_since timestamptz)
returns table (kind text, n bigint, units bigint, cost_eur numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' and not private.is_member(p_business_id) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  return query
    select u.kind, count(*), coalesce(sum(u.units), 0)::bigint, coalesce(sum(u.cost_eur), 0)
    from public.usage_events u
    where u.business_id = p_business_id and u.created_at >= p_since
    group by u.kind;
end;
$$;

-- Empfänger-Status je Kampagne
create or replace function public.campaign_recipient_stats(p_business_id uuid)
returns table (campaign_id uuid, status text, n bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' and not private.is_member(p_business_id) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  return query
    select r.campaign_id, r.status, count(*)
    from public.campaign_recipients r
    where r.business_id = p_business_id
    group by r.campaign_id, r.status;
end;
$$;

revoke all on function public.usage_summary(uuid, timestamptz) from public, anon;
revoke all on function public.campaign_recipient_stats(uuid) from public, anon;
grant execute on function public.usage_summary(uuid, timestamptz) to authenticated, service_role;
grant execute on function public.campaign_recipient_stats(uuid) to authenticated, service_role;
create index campaign_recipients_business_campaign_idx on public.campaign_recipients (business_id, campaign_id, status);
