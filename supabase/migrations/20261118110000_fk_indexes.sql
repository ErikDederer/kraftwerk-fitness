-- Indizes auf Fremdschlüssel ohne passenden Index (Supabase Performance Advisor „unindexed_foreign_keys“, 28 Funde).
-- Ein Fremdschlüssel gilt als gedeckt, wenn ein gültiger Index mit genau seinen Spalten beginnt (Reihenfolge egal) –
-- dieselbe Regel wie der Advisor (Teilindizes zählen mit).
-- Nur dann wird ein neuer Index angelegt – keine Duplikate bestehender Indizes; idempotent.
-- Namen: <tabelle>_<spalten>_fk_idx (auf 63 Zeichen gekürzt).

do $$
declare
  fk record;
  cols text;
  idx_name text;
begin
  for fk in
    select c.conrelid, c.conrelid::regclass as tbl, c.conkey, rel.relname
    from pg_constraint c
    join pg_class rel on rel.oid = c.conrelid
    join pg_namespace n on n.oid = rel.relnamespace
    where c.contype = 'f' and n.nspname = 'public'
      and not exists (
        select 1 from pg_index i
        where i.indrelid = c.conrelid
          and i.indisvalid
          and i.indnkeyatts >= cardinality(c.conkey)
          and (select array_agg(k order by k) from unnest((i.indkey::int2[])[0:cardinality(c.conkey) - 1]) k)
              = (select array_agg(k order by k) from unnest(c.conkey) k)
      )
  loop
    select string_agg(quote_ident(a.attname), ', ' order by u.ord), string_agg(a.attname, '_' order by u.ord)
      into cols, idx_name
    from unnest(fk.conkey) with ordinality as u(attnum, ord)
    join pg_attribute a on a.attrelid = fk.conrelid and a.attnum = u.attnum;
    idx_name := left(fk.relname || '_' || idx_name, 56) || '_fk_idx';
    execute format('create index if not exists %I on %s (%s)', idx_name, fk.tbl, cols);
  end loop;
end $$;
