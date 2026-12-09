-- Сметчик считает сам на подписке Claude владельца (решение 09.12.2026): «Передать сметчику»
-- и ответы менеджера запускают запланированную задачу «Сметчик» в Claude по API-адресу
-- (lib/deals/smetchikFire.ts); задача берёт заявку инструментом smeta_take и считает через
-- коннектор M-Glass. Поля — чтобы карточка показывала «сметчик считает», заявку не взяли
-- дважды (запуск по кнопке + почасовая проверка), а сбой запуска был виден.
alter table public.deal_estimates
  add column if not exists agent_fired_at    timestamptz,  -- когда приложение запустило сметчика
  add column if not exists agent_session_url text,         -- сессия Claude, которая считает (для владельца)
  add column if not exists agent_run_at      timestamptz,  -- когда сметчик взял заявку (smeta_take)
  add column if not exists agent_error       text;         -- сбой запуска человеческим языком
