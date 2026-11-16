-- Beispiel-Chats der Branchenseiten: Die erste Antwort der Assistentin stellt sich als KI vor (Art. 50 KI-VO).
-- „Hallo, ich bin Tresa, die digitale Assistenz (KI). …“ – ein führendes „Hallo! “ entfällt.
-- Idempotent: bereits angepasste Nachrichten bleiben, wie sie sind. Quelle bleibt scripts/branch-packages/catalog.ts.

with first_assistant as (
  select bp.code, min(t.i) - 1 as idx
  from public.branch_packages bp
  cross join lateral jsonb_array_elements(bp.landing -> 'chat') with ordinality as t(e, i)
  where jsonb_typeof(bp.landing -> 'chat') = 'array'
    and t.e ->> 'from' = 'assistant'
  group by bp.code
)
update public.branch_packages bp
set landing = jsonb_set(
  bp.landing,
  array['chat', fa.idx::text, 'text'],
  to_jsonb(
    'Hallo, ich bin Tresa, die digitale Assistenz (KI). '
    || regexp_replace(bp.landing -> 'chat' -> fa.idx::int ->> 'text', '^Hallo! ', '')
  )
)
from first_assistant fa
where fa.code = bp.code
  and (bp.landing -> 'chat' -> fa.idx::int ->> 'text') not like 'Hallo, ich bin Tresa, die digitale Assistenz (KI)%';
