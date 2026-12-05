-- Л1/Л2 — учёт этапов цеха по физическим листам, а не по позиции заказа.
--
-- До этого в production_tasks была ОДНА строка на (заказ, позиция, этап), и отметка была
-- бинарной: позиция 05905/12 — 39 листов, упаковать 20 из них было некуда записать.
--
-- Факт — отметка листа. Счётчики у задачи — производные, их держит триггер, чтобы старые
-- экраны, читающие production_tasks.status, продолжали работать без правок.

create table if not exists production_piece_marks (
  id             bigserial primary key,
  order_id       bigint      not null references b2b_orders(id) on delete cascade,
  item_index     int         not null,
  piece          int         not null check (piece >= 1),
  stage_key      text        not null,
  marked_at      timestamptz not null default now(),
  marked_by      uuid,
  marked_by_name text,
  -- scan — пикнули наклейку; manual — ввели число руками; cascade — закрыт предыдущий
  -- этап; batch — лист загружен в партию закалки
  source         text        not null default 'scan' check (source in ('scan','manual','cascade','batch')),
  production_day date        not null default (now() at time zone 'Europe/Moscow')::date,
  -- откат гасит отметку, а не удаляет её: иначе статистика закрытого месяца меняется
  -- задним числом и перестаёт сходиться сама с собой
  undone_at      timestamptz,
  undone_by      uuid,
  undone_by_name text,
  undone_reason  text
);

-- Второй скан того же листа на том же этапе не создаёт второй факт. Индекс частичный:
-- погашенная отметка не мешает отметить лист заново после переделки.
create unique index if not exists production_piece_marks_live_uniq
  on production_piece_marks (order_id, item_index, piece, stage_key)
  where undone_at is null;

create index if not exists production_piece_marks_order_idx
  on production_piece_marks (order_id, item_index, stage_key) where undone_at is null;
create index if not exists production_piece_marks_day_idx
  on production_piece_marks (production_day, stage_key) where undone_at is null;

alter table production_tasks add column if not exists pieces_total int;
alter table production_tasks add column if not exists pieces_done  int not null default 0;

comment on column production_tasks.pieces_total is
  'Листов в позиции (items[item_index].quantity, 1 при пустом). NULL у старых строк — читатель берёт status.';
comment on column production_tasks.pieces_done is
  'Живых отметок листов на этом этапе. Производное от production_piece_marks, держит триггер.';

-- pieces_total у существующих строк — из количества в позиции заказа
update production_tasks t
set pieces_total = greatest(1, coalesce(((o.items -> t.item_index) ->> 'quantity')::numeric, 1)::int)
from b2b_orders o
where o.id = t.order_id
  and t.pieces_total is null
  and jsonb_typeof(o.items) = 'array'
  and t.item_index < jsonb_array_length(o.items);

update production_tasks set pieces_total = 1 where pieces_total is null;

-- Пересчёт счётчика и статуса одной задачи. status остаётся прежним словарём
-- (queued / in_progress / done) — нового значения не вводим, in_progress уже в ходу.
create or replace function production_task_recount(p_order_id bigint, p_item_index int, p_stage_key text)
returns void language plpgsql security definer set search_path = public as $$
declare v_done int;
begin
  select count(*) into v_done
  from production_piece_marks
  where order_id = p_order_id and item_index = p_item_index
    and stage_key = p_stage_key and undone_at is null;

  update production_tasks t
  set pieces_done = v_done,
      status = case
                 when v_done >= coalesce(t.pieces_total, 1) then 'done'
                 when v_done > 0                            then 'in_progress'
                 -- ноль отметок: 'done', поставленный старым путём (кнопка на позиции),
                 -- не сбрасываем — у исторических отметок листов нет вовсе
                 when t.status = 'done'                     then 'done'
                 else 'queued'
               end,
      completed_at = case
                       when v_done >= coalesce(t.pieces_total, 1)
                         then coalesce(t.completed_at, now())
                       when v_done < coalesce(t.pieces_total, 1) and t.pieces_done >= coalesce(t.pieces_total, 1)
                         then null   -- откат последнего листа снимает и дату закрытия
                       else t.completed_at
                     end,
      updated_at = now()
  where t.order_id = p_order_id and t.item_index = p_item_index and t.stage_key = p_stage_key;
end $$;

create or replace function production_piece_marks_sync() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform production_task_recount(
    coalesce(new.order_id, old.order_id),
    coalesce(new.item_index, old.item_index),
    coalesce(new.stage_key, old.stage_key));
  return null;
end $$;

drop trigger if exists production_piece_marks_sync_trg on production_piece_marks;
create trigger production_piece_marks_sync_trg
  after insert or update or delete on production_piece_marks
  for each row execute function production_piece_marks_sync();

-- Доступ. Таблица записывает, КТО и СКОЛЬКО листов сделал — это выработка человека.
-- Партнёр в кабинете тоже authenticated, поэтому читает ШТАТ, а не «все вошедшие»:
-- иначе партнёр видел бы имена наших рабочих и темп цеха. Пишет только сервер под
-- service-role после проверки роли в маршруте (lib/apiAuth) — как у production_tasks.
alter table production_piece_marks enable row level security;

drop policy if exists piece_marks_read on production_piece_marks;
create policy piece_marks_read_staff on production_piece_marks
  for select to authenticated using (not is_partner());
