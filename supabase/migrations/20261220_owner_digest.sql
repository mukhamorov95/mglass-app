-- Утренняя сводка владельцу (09.12.2026). Владелец получал по утрам 8–10 отдельных
-- сообщений от кронов и не читал ни одно. Теперь плановые отчёты (сверки, агенты цеха
-- и CEO, рекомендации) кладут сюда строку, а сводка в 09:05 МСК собирает их в одно
-- сообщение по четырём блокам и ставит sent_at. Аварии по-прежнему уходят сразу.
-- Пишет и читает только сервер.
create table if not exists owner_digest_items (
  id         bigserial primary key,
  source     text        not null,               -- имя крона или агента
  block      text        not null check (block in ('money', 'sales', 'shop', 'decide')),
  title      text        not null,               -- одна строка для сводки
  body       text,                               -- полный отчёт (HTML Telegram)
  alarm      boolean     not null default false, -- ушло сразу как авария
  created_at timestamptz not null default now(),
  sent_at    timestamptz
);

create index if not exists owner_digest_items_pending_idx on owner_digest_items (created_at) where sent_at is null;

alter table owner_digest_items enable row level security;
-- Политик нет намеренно: service role их обходит, остальным — ничего.
revoke all on owner_digest_items from anon, authenticated;
