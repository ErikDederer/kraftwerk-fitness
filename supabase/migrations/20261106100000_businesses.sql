-- Aufgabe 31: Tresen AI wird branchenübergreifend.
-- „studios“ heißt ab jetzt „businesses“, jede fachliche Tabelle trägt „business_id“.
-- Umbenennen (nicht neu anlegen): alle Daten, Fremdschlüssel, Indizes und RLS-Richtlinien bleiben erhalten
-- (Postgres verweist dort intern über Objekt-IDs, nicht über Namen). Nur Funktionsrümpfe sind Text und
-- werden unten generisch umgeschrieben; Ausführungsrechte bleiben exakt erhalten.

-- 1. Tabellen und Spalten
alter table public.studios rename to businesses;
alter table public.studio_subscriptions rename to business_subscriptions;

do $$
declare r record;
begin
  for r in
    select c.table_schema, c.table_name
    from information_schema.columns c
    join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name
    where c.table_schema = 'public' and c.column_name = 'studio_id' and t.table_type = 'BASE TABLE'
  loop
    execute format('alter table %I.%I rename column studio_id to business_id', r.table_schema, r.table_name);
  end loop;
end $$;

-- 2. Namen von Constraints, Indizes, Triggern und Richtlinien (rein kosmetisch, aber einheitlich)
do $$
declare r record;
begin
  for r in
    select n.nspname, cl.relname, co.conname
    from pg_constraint co
    join pg_class cl on cl.oid = co.conrelid
    join pg_namespace n on n.oid = cl.relnamespace
    where n.nspname = 'public' and co.conname like '%studio%'
  loop
    execute format('alter table %I.%I rename constraint %I to %I', r.nspname, r.relname, r.conname,
      replace(replace(r.conname, 'studios', 'businesses'), 'studio', 'business'));
  end loop;

  for r in
    select n.nspname, cl.relname
    from pg_class cl join pg_namespace n on n.oid = cl.relnamespace
    where n.nspname = 'public' and cl.relkind = 'i' and cl.relname like '%studio%'
  loop
    execute format('alter index %I.%I rename to %I', r.nspname, r.relname,
      replace(replace(r.relname, 'studios', 'businesses'), 'studio', 'business'));
  end loop;

  for r in
    select n.nspname, cl.relname, tg.tgname
    from pg_trigger tg
    join pg_class cl on cl.oid = tg.tgrelid
    join pg_namespace n on n.oid = cl.relnamespace
    where n.nspname = 'public' and not tg.tgisinternal and tg.tgname like '%studio%'
  loop
    execute format('alter trigger %I on %I.%I rename to %I', r.tgname, r.nspname, r.relname,
      replace(r.tgname, 'studio', 'business'));
  end loop;

  for r in
    select schemaname, tablename, policyname from pg_policies
    where schemaname = 'public' and policyname like '%studio%'
  loop
    execute format('alter policy %I on %I.%I rename to %I', r.policyname, r.schemaname, r.tablename,
      replace(replace(r.policyname, 'studios', 'businesses'), 'studio', 'business'));
  end loop;
end $$;

-- 3. Funktionen
-- Funktionsnamen mit „studio“ umbenennen (Objekt-ID bleibt, Trigger/Richtlinien zeigen weiter darauf)
do $$
declare r record;
begin
  for r in
    select n.nspname, p.proname, pg_get_function_identity_arguments(p.oid) as args
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private') and p.prokind = 'f' and p.proname like '%studio%'
  loop
    execute format('alter function %I.%I(%s) rename to %I', r.nspname, r.proname, r.args,
      replace(r.proname, 'studio', 'business'));
  end loop;
end $$;

-- Rümpfe umschreiben. Funktionen ohne abhängige Objekte bekommen auch neue Parameternamen
-- (p_studio_id → p_business_id; dafür drop + create, Rechte werden wiederhergestellt).
-- Funktionen, von denen Richtlinien/Trigger abhängen, behalten ihre Parameternamen (create or replace).
do $$
declare
  r record;
  a record;
  def text;
  can_rename_params boolean;
  target text;
begin
  for r in
    select p.oid, n.nspname, p.proname, p.proacl,
      pg_get_function_identity_arguments(p.oid) as args,
      exists (select 1 from pg_depend d where d.refobjid = p.oid and d.deptype = 'n') as has_deps,
      coalesce(array_to_string(p.proargnames, ','), '') like '%studio%' as studio_params
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private') and p.prokind = 'f'
      and (p.prosrc like '%studio%' or coalesce(array_to_string(p.proargnames, ','), '') like '%studio%')
  loop
    def := pg_get_functiondef(r.oid);
    def := regexp_replace(def, '\mstudio_subscriptions\M', 'business_subscriptions', 'g');
    def := regexp_replace(def, '\mstudios\M', 'businesses', 'g');
    def := regexp_replace(def, '\mstudio_id\M', 'business_id', 'g');
    def := regexp_replace(def, '\mforbid_studio_change\M', 'forbid_business_change', 'g');
    can_rename_params := r.studio_params and not r.has_deps;
    if can_rename_params then
      def := regexp_replace(def, '\mp_studio_id\M', 'p_business_id', 'g');
      def := regexp_replace(def, '\mv_studio_id\M', 'v_business_id', 'g');
      def := regexp_replace(def, '\mstudio_name\M', 'business_name', 'g');
      execute format('drop function %I.%I(%s)', r.nspname, r.proname, r.args);
    end if;
    execute def;

    if can_rename_params then
      target := format('%I.%I(%s)', r.nspname, r.proname, r.args);
      execute format('revoke all on function %s from public, anon, authenticated, service_role', target);
      if r.proacl is null then
        execute format('grant execute on function %s to public', target);
      else
        for a in select * from aclexplode(r.proacl) loop
          if a.privilege_type = 'EXECUTE' then
            if a.grantee = 0 then
              execute format('grant execute on function %s to public', target);
            else
              execute format('grant execute on function %s to %I', target, (select rolname from pg_roles where oid = a.grantee));
            end if;
          end if;
        end loop;
      end if;
    end if;
  end loop;
end $$;

-- Kontrolle: kein Funktionsrumpf verweist mehr auf alte Tabellen-/Spaltennamen
do $$
declare bad text;
begin
  select string_agg(n.nspname || '.' || p.proname, ', ') into bad
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'private') and p.prokind = 'f'
    and (p.prosrc ~ '\mstudios\M' or p.prosrc ~ '\mstudio_id\M' or p.prosrc ~ '\mstudio_subscriptions\M');
  if bad is not null then
    raise exception 'Funktionen verweisen noch auf studio*: %', bad;
  end if;
end $$;
