/**
 * EXPLAIN ANALYZE der wichtigsten App-Abfragen als echte Nutzerrolle (authenticated + JWT-Claims → RLS aktiv).
 * Genutzt von e2e/performance.spec.ts (nach `pnpm db:seed --large`) und `pnpm perf:explain`.
 */
import postgres from "postgres";

export type ExplainResult = { name: string; ms: number; seqScans: string[] };

export async function explainAppQueries(dbUrl: string, ownerEmail: string): Promise<ExplainResult[]> {
  const sql = postgres(dbUrl, { max: 1, onnotice: () => {} });
  try {
    const [user] = await sql`select id from auth.users where email = ${ownerEmail}`;
    const [biz] = await sql`select m.business_id from public.staff_memberships m join public.businesses b on b.id = m.business_id
                            where m.user_id = ${user.id} and b.slug = 'demo-studio-nord'`;
    const [conv] = await sql`select v.id from public.conversations v join public.contacts c on c.id = v.contact_id
                             where c.display_name = 'Lasttest Langes Gespräch'`;
    const [mid] = await sql`select created_at, id from public.messages where conversation_id = ${conv.id}
                            order by created_at desc, id desc offset 1500 limit 1`;
    const b = biz.business_id as string;
    const c = conv.id as string;
    const claims = JSON.stringify({ sub: user.id, role: "authenticated" });
    const since = new Date(Date.now() - 30 * 86_400_000).toISOString();

    const queries: [string, string][] = [
      ["Gesprächsliste (erste Seite)", `select v.id, v.status, v.last_message_at, v.last_message_preview, c.display_name from public.conversations v join public.contacts c on c.id = v.contact_id where v.business_id = '${b}' order by v.last_message_at desc, v.id desc limit 51`],
      ["Gesprächsliste (Status-Filter)", `select v.id from public.conversations v where v.business_id = '${b}' and v.status = 'team_required' order by v.last_message_at desc, v.id desc limit 51`],
      ["Gesprächssuche (Name)", `select v.id from public.conversations v join public.contacts c on c.id = v.contact_id where v.business_id = '${b}' and c.display_name ilike '%Kontakt 0042%' order by v.last_message_at desc, v.id desc limit 51`],
      ["Verlauf: letzte 50", `select * from public.messages_page('${c}', null, null, 51)`],
      ["Verlauf: ältere (Mitte)", `select * from public.messages_page('${c}', '${(mid.created_at as Date).toISOString()}', '${mid.id}', 51)`],
      ["Modellkontext: letzte 12", `select role, body, meta, created_at from public.messages where business_id = '${b}' and conversation_id = '${c}' and role in ('customer', 'assistant', 'staff') order by created_at desc, id desc limit 12`],
      ["Zusammenfassung: Älteres vor dem Fenster", `select id, role, body, meta, created_at from public.messages where business_id = '${b}' and conversation_id = '${c}' and role in ('customer', 'assistant', 'staff') and created_at < '${(mid.created_at as Date).toISOString()}' order by created_at asc, id asc limit 60`],
      ["Anfragen (offen)", `select id, created_at, status, fields from public.inquiries where business_id = '${b}' and status in ('new', 'in_progress') order by created_at desc, id desc limit 31`],
      ["Belegungsplan (14 Tage)", `select id, resource_id, starts_at, ends_at from public.bookings where business_id = '${b}' and status = 'confirmed' and starts_at < now() + interval '14 days' and ends_at > now() order by starts_at limit 500`],
      ["Kontakte (erste Seite)", `select id, display_name from public.contacts where business_id = '${b}' order by created_at desc, id desc limit 51`],
      ["Kontakte (Keyset tief)", `select id from public.contacts where business_id = '${b}' and (created_at, id) < (now() - interval '9000 minutes', 'ffffffff-ffff-ffff-ffff-ffffffffffff') order by created_at desc, id desc limit 51`],
      ["Kontaktsuche (Trigramm)", `select id from public.contacts where business_id = '${b}' and search_text ilike '%kontakt 0999%' order by created_at desc, id desc limit 51`],
      ["Kontakte zählen (alle Filter)", `select public.contact_counts('${b}', null, null)`],
      ["Kontakte zählen (mit Suche)", `select public.contact_counts('${b}', 'kontakt 0999', null)`],
      ["Kennzahlen „Start“", `select public.overview_counts('${b}', now() - interval '7 days', '${since}', date_trunc('month', now()), 'probetraining')`],
      ["Termine (Woche)", `select id from public.bookings where business_id = '${b}' and starts_at >= now() and starts_at < now() + interval '7 days' order by starts_at`],
    ];

    const results: ExplainResult[] = [];
    for (const [name, q] of queries) {
      // Warmlauf (Cache), dann messen
      const rows = await sql.begin(async (tx) => {
        await tx.unsafe(`set local role authenticated`);
        await tx.unsafe(`select set_config('request.jwt.claims', '${claims}', true)`);
        await tx.unsafe(q);
        return tx.unsafe(`explain (analyze, format json) ${q}`);
      });
      const plan = (rows[0] as unknown as { "QUERY PLAN": [{ "Execution Time": number; "Planning Time": number; Plan: unknown }] })["QUERY PLAN"][0];
      const seqScans: string[] = [];
      const walk = (n: { "Node Type"?: string; "Relation Name"?: string; "Actual Rows"?: number; Plans?: unknown[] }) => {
        if (n["Node Type"] === "Seq Scan" && ["contacts", "conversations", "messages"].includes(n["Relation Name"] ?? "")) seqScans.push(n["Relation Name"]!);
        for (const child of (n.Plans ?? []) as (typeof n)[]) walk(child);
      };
      walk(plan.Plan as never);
      results.push({ name, ms: Math.round((plan["Execution Time"] + plan["Planning Time"]) * 10) / 10, seqScans });
    }
    return results;
  } finally {
    await sql.end();
  }
}
