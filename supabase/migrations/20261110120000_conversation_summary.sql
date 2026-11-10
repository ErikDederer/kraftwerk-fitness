-- Aufgabe 36: Modellkontext = letzte N Nachrichten + gespeicherte Zusammenfassung.
-- Lange Gespräche (tausende Nachrichten) kosten damit gleich viel wie kurze; ältere Inhalte bleiben als
-- knappe Zusammenfassung erhalten. Die Zusammenfassung ist ein personenbezogener Inhalt:
-- Sie wird beim Löschen eines Kontakts und nach Ablauf der Aufbewahrungsfrist entfernt.

alter table public.conversations
  add column summary text not null default '' check (char_length(summary) <= 2000),
  add column summary_upto timestamptz,
  add column summary_upto_id uuid;
comment on column public.conversations.summary is
  'Fortlaufende Zusammenfassung der Nachrichten vor dem Kontextfenster (bis summary_upto). Nur für die Assistenz.';

-- Löschen (Art. 17) und Aufbewahrungsfrist entfernen auch die Zusammenfassung.
-- Die Funktionen werden gezielt ergänzt statt neu geschrieben (Rechte und Rest bleiben unverändert).
do $$
declare def text; patched text;
begin
  def := pg_get_functiondef('public.staff_anonymize_contact(uuid)'::regprocedure);
  patched := replace(def, 'assistant_state = ''{}''::jsonb,', 'assistant_state = ''{}''::jsonb, summary = '''', summary_upto = null, summary_upto_id = null,');
  if patched = def then raise exception 'staff_anonymize_contact: Stelle für summary nicht gefunden'; end if;
  execute patched;

  def := pg_get_functiondef('public.apply_retention(uuid, timestamptz)'::regprocedure);
  patched := replace(def, '  get diagnostics v_count = row_count;
  update public.inquiries', '  get diagnostics v_count = row_count;
  update public.conversations c
     set summary = '''', summary_upto = null, summary_upto_id = null
   where c.business_id = p_business_id and c.status = ''closed''
     and c.last_message_at < p_now - make_interval(days => v_days)
     and c.summary <> '''';
  update public.inquiries');
  if patched = def then raise exception 'apply_retention: Stelle für summary nicht gefunden'; end if;
  execute patched;
end $$;
