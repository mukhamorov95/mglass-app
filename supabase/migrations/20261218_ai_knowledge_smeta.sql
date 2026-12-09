-- Раздел «Сметы» в базе знаний: опыт сметчика B2B/B2C (lib/smeta/knowledge.ts).
-- Одна база на всю программу; боту Авито раздел не виден — for_bot = false принудительно.

alter table public.ai_knowledge drop constraint if exists ai_knowledge_category_check;
alter table public.ai_knowledge add constraint ai_knowledge_category_check check (category in (
  'company','products','process','pricing','guarantee','objections','competitors','b2b',
  'playbook','phrases','mistakes','smeta'
));

alter table public.ai_knowledge drop constraint if exists ai_knowledge_smeta_not_for_bot;
alter table public.ai_knowledge add constraint ai_knowledge_smeta_not_for_bot
  check (category <> 'smeta' or for_bot = false);
