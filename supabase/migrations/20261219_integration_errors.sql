-- Журнал сбоев интеграций (08.12.2026). cron_runs хранит только ПОСЛЕДНЮЮ ошибку крона,
-- поэтому «телефония час падала вечером, а утром прошла» в утреннюю сводку не попадало.
-- Здесь — каждая ошибка строкой: крон (source = имя крона) и сбои внутри работы, которые
-- крон не роняют (например, ИИ-разметка заявки Авито). Хранится 30 дней, чистит утренняя
-- сводка. Пишет и читает только сервер.
create table if not exists integration_errors (
  id     bigserial primary key,
  source text        not null,
  error  text        not null,
  at     timestamptz not null default now()
);

create index if not exists integration_errors_at_idx on integration_errors (at desc);

alter table integration_errors enable row level security;
-- Политик нет намеренно: service role их обходит, остальным — ничего.
revoke all on integration_errors from anon, authenticated;
