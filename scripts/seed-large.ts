/**
 * Lasttest-Daten (nur lokal) für Demo-Studio Nord: 10.000 Kontakte, 500 Gespräche mit je 4 Nachrichten
 * und 1 Gespräch mit 3.000 Nachrichten. Aufruf über `pnpm db:seed --large` (nach dem normalen Seed).
 * Alles fiktiv; Namen „Lasttest …“, Telefonnummern aus dem fiktiven Bereich +49 151 0…
 */
import postgres from "postgres";
import { DEMO_BUSINESS_ID } from "../src/server/demo/seed-data";

export const LARGE = { contacts: 10_000, conversations: 500, longThread: 3_000 } as const;
export const LONG_THREAD_NAME = "Lasttest Langes Gespräch";

export async function seedLarge(dbUrl: string) {
  const sql = postgres(dbUrl, { max: 1, onnotice: () => {} });
  const b = DEMO_BUSINESS_ID;
  try {
    await sql.begin(async (tx) => {
      await tx`delete from public.contacts where business_id = ${b} and display_name like 'Lasttest %'`;
      await tx`
        insert into public.contacts (business_id, display_name, phone, source, lifecycle, created_at, last_visit_at)
        select ${b}, 'Lasttest Kontakt ' || lpad(g::text, 5, '0'), '+491510' || lpad(g::text, 7, '0'),
               (array['whatsapp','instagram','web_widget','import','facebook'])[1 + g % 5],
               case when g % 3 = 0 then 'member' else 'lead' end,
               now() - (g || ' minutes')::interval,
               case when g % 3 = 0 then now() - ((g % 200) || ' days')::interval end
        from generate_series(1, ${LARGE.contacts}) g`;
      // 500 Gespräche mit je 4 Nachrichten
      await tx`
        insert into public.conversations (business_id, contact_id, channel, status, created_at, last_message_at)
        select ${b}, c.id, (array['whatsapp','instagram','web','facebook'])[1 + n % 4],
               (array['ai_active','closed','team_required','team_active','awaiting_reply'])[1 + n % 5],
               now() - ((n * 90) || ' minutes')::interval, now() - ((n * 90 - 3) || ' minutes')::interval
        from (select id, row_number() over (order by display_name) as n from public.contacts
              where business_id = ${b} and display_name like 'Lasttest Kontakt %' order by display_name limit ${LARGE.conversations}) c`;
      await tx`
        insert into public.messages (business_id, conversation_id, role, body, created_at, delivery_status)
        select ${b}, v.id, r.role, r.body, v.created_at + (r.k || ' minutes')::interval, 'local'
        from public.conversations v
        join public.contacts c on c.id = v.contact_id and c.display_name like 'Lasttest Kontakt %'
        cross join (values (0, 'customer', 'Hallo, wann habt ihr geöffnet?'),
                           (1, 'assistant', 'Hallo! Wir haben Mo–Fr 6–23 Uhr geöffnet.'),
                           (2, 'customer', 'Kann ich morgen vorbeikommen?'),
                           (3, 'assistant', 'Gern, ich habe morgen 17:00 oder 18:30 Uhr frei.')) as r(k, role, body)
        where v.business_id = ${b}`;
      // Ein sehr langes Gespräch
      const [contact] = await tx`
        insert into public.contacts (business_id, display_name, phone, source)
        values (${b}, ${LONG_THREAD_NAME}, '+491519999999', 'whatsapp') returning id`;
      const [conv] = await tx`
        insert into public.conversations (business_id, contact_id, channel, status, created_at, last_message_at)
        values (${b}, ${contact.id}, 'whatsapp', 'ai_active', now() - interval '30 days', now() - interval '1 minute') returning id`;
      await tx`
        insert into public.messages (business_id, conversation_id, role, body, created_at, delivery_status)
        select ${b}, ${conv.id}, case when g % 2 = 0 then 'customer' else 'assistant' end,
               'Nachricht ' || g || case when g % 2 = 0 then ' – Frage der Kundin' else ' – Antwort der Assistentin' end,
               now() - interval '30 days' + (g || ' minutes')::interval, 'local'
        from generate_series(1, ${LARGE.longThread}) g`;
    });
    await sql`analyze public.contacts, public.conversations, public.messages`;
  } finally {
    await sql.end();
  }
}
