-- Kanäle für Nicht-Techniker: Status je Kanal und Website-Chat, automatisch gepflegt.
-- connected_channels: Kanäle mit Inbox im Studio-Account (abgeglichen über die Chatwoot-API bzw. eingehende Ereignisse).
-- web_widget_token ist kein Geheimnis (steht im Website-Code), daher im Klartext.
alter table public.chatwoot_links
  add column connected_channels text[] not null default '{}'
    check (connected_channels <@ array['whatsapp', 'instagram', 'facebook', 'web']::text[]),
  add column web_inbox_id bigint check (web_inbox_id > 0),
  add column web_widget_token text check (web_widget_token ~ '^[A-Za-z0-9_-]{8,64}$'),
  add column channels_synced_at timestamptz;

grant select (connected_channels, web_inbox_id, web_widget_token, channels_synced_at) on public.chatwoot_links to authenticated;
