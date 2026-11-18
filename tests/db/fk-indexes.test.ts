import { afterAll, describe, expect, it } from "vitest";
import { sql } from "../support/db";

/** Migration 20261118110000: jeder Fremdschlüssel in public hat einen Index, keine doppelten Indizes. */
const db = sql();
afterAll(async () => {
  await db.end();
});

describe("Indizes auf Fremdschlüssel", () => {
  it("kein Fremdschlüssel in public ohne Index, der mit seinen Spalten beginnt (Advisor unindexed_foreign_keys)", async () => {
    const rows = await db<{ fk: string }[]>`
      select c.conname as fk
      from pg_constraint c
      join pg_class rel on rel.oid = c.conrelid
      join pg_namespace n on n.oid = rel.relnamespace
      where c.contype = 'f' and n.nspname = 'public'
        and not exists (
          select 1 from pg_index i
          where i.indrelid = c.conrelid and i.indisvalid
            and i.indnkeyatts >= cardinality(c.conkey)
            and (select array_agg(k order by k) from unnest((i.indkey::int2[])[0:cardinality(c.conkey) - 1]) k)
                = (select array_agg(k order by k) from unnest(c.conkey) k)
        )
      order by 1`;
    expect(rows.map((r) => r.fk)).toEqual([]);
  });

  it("die neuen Indizes doppeln keinen bestehenden (gleiche Tabelle, Spalten und Bedingung)", async () => {
    const rows = await db<{ idx: string; dup: string }[]>`
      select a.indexrelid::regclass::text as idx, b.indexrelid::regclass::text as dup
      from pg_index a
      join pg_index b on b.indrelid = a.indrelid and b.indexrelid <> a.indexrelid
        and b.indkey::text = a.indkey::text
        and coalesce(pg_get_expr(b.indpred, b.indrelid), '') = coalesce(pg_get_expr(a.indpred, a.indrelid), '')
        and coalesce(pg_get_expr(b.indexprs, b.indrelid), '') = coalesce(pg_get_expr(a.indexprs, a.indrelid), '')
      where a.indexrelid::regclass::text like '%\\_fk\\_idx'`;
    expect(rows).toEqual([]);
    const [{ count }] = await db<{ count: number }[]>`select count(*)::int as count from pg_indexes where schemaname = 'public' and indexname like '%\\_fk\\_idx'`;
    expect(count).toBeGreaterThanOrEqual(28);
  });
});
