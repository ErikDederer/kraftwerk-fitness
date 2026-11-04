-- Tresen AI – Mandantenfähigkeit: alles Studio-Spezifische liegt in den Studio-Einstellungen.
--   * assistant_name: Name der digitalen Assistenz (KI-Offenlegung, Erinnerungen, Oberfläche)
--   * address_form:   Anrede der Kund·innen (du/Sie) – steuert feste Texte und Systemanweisung
--   * slug:           stabiler, URL-tauglicher Kurzname (Onboarding, Links)

alter table public.studios
  add column assistant_name text not null default 'Tresa'
    check (assistant_name ~ '^[[:alpha:]][[:alpha:] .''-]{0,39}$'),
  add column address_form text not null default 'du' check (address_form in ('du', 'sie')),
  add column slug text unique check (slug ~ '^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])?$');

-- Inhaber·in/Admin dürfen diese Einstellungen ändern (Policy studios_update prüft is_admin)
grant update (name, assistant_name, address_form) on public.studios to authenticated;

-- Systemtext ohne festen Assistenznamen
create or replace function public.staff_return_to_ai(p_conversation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.conversations;
begin
  v := private.lock_conversation_for_staff(p_conversation_id);
  if v.status = 'ai_active' then
    return;
  end if;
  update public.conversations
     set status = 'ai_active', assigned_user_id = null, handoff_reason = null, ai_epoch = ai_epoch + 1,
         assistant_state = '{}'::jsonb
   where id = v.id;
  perform private.add_system_message(v.studio_id, v.id, format('An die Assistenz zurückgegeben (%s)', private.staff_name(v.studio_id)));
  perform private.audit(v.studio_id, 'staff', 'conversation.returned_to_ai', 'conversation', v.id, jsonb_build_object('from', v.status));
end;
$$;
