-- Сметчик спрашивает, менеджер отвечает в карточке сделки (смета по фото с габаритами).
-- questions: [{ q, answer, answered_by, answered_at }]. Статус 'questions' — ждём ответа менеджера;
-- ответ на все вопросы возвращает заявку в 'requested'.

alter table public.deal_estimates add column if not exists questions jsonb not null default '[]'::jsonb;
alter table public.deal_estimates drop constraint if exists deal_estimates_status_check;
alter table public.deal_estimates add constraint deal_estimates_status_check
  check (status in ('requested', 'questions', 'estimated', 'kp_draft', 'cancelled'));
