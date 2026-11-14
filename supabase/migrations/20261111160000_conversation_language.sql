-- Aufgabe 51: Sprache der Kundin je Gespräch. Der Server erkennt sie aus den Nachrichten und antwortet
-- (feste Texte und Modell) in dieser Sprache. Das Wissen des Betriebs bleibt deutsch.
-- Idempotent geschrieben: darf mehrfach laufen (z. B. von Hand eingespielt in der öffentlichen Demo).
alter table public.conversations
  add column if not exists language text not null default 'de' check (language in ('de', 'en', 'tr', 'ru', 'pl', 'ar', 'uk'));
comment on column public.conversations.language is 'Sprache der Kundin (vom Server erkannt): de, en, tr, ru, pl, ar, uk';
grant select (language) on public.conversations to authenticated;
