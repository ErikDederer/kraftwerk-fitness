-- Kanal-Karten zeigen das verbundene Konto (Nummer, Profil, Seite, Website) und erlauben „Trennen“.
-- channel_accounts: { "<kanal>": { "label": text, "inbox_id": bigint|null } } – kein Geheimnis.
-- web_live_at: erste eingehende Nachricht über den Website-Chat – vorher ist der Code noch nicht eingebaut.
alter table public.chatwoot_links
  add column channel_accounts jsonb not null default '{}'::jsonb check (jsonb_typeof(channel_accounts) = 'object'),
  add column web_live_at timestamptz;

update public.chatwoot_links l set web_live_at = now()
 where 'web' = any (l.connected_channels)
   and exists (
     select 1 from public.conversations c
      where c.studio_id = l.studio_id and c.channel = 'web' and c.chatwoot_conversation_id is not null
   );

grant select (channel_accounts, web_live_at) on public.chatwoot_links to authenticated;
