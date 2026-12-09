-- Контент-конвейер по расписанию (09.12.2026, слово владельца: «автор пишет минимум
-- два раза в день, есть редактор, кто-то ищет темы для SEO и GEO, фоторедактор
-- потихоньку обрабатывает наши фото и складывает в папку обработанных»).
--
-- Цепочка: искатель тем → content_topics → автор → content_drafts (draft) → редактор
-- (edited) → юрист (legal_ok | legal_block) → владелец (owner_ok | rejected) → публикатор
-- (published). Публикатор — только после owner_ok, это «да» владельца кнопкой на экране
-- /marketing/content.
--
-- Фоторедактор: photo_editor_take() выдаёт кадр из montage_media с билетом; по билету
-- сервер отдаёт ссылку на исходник (/api/agents/photo-editor/source) и принимает
-- обработанный кадр (/api/agents/photo-editor/result) в хранилище marketing-photos
-- (+ копия на Яндекс Диск, если на сервере есть токен).
--
-- Пишут и читают только сервер и сессии агентов через коннектор Supabase.

create table if not exists content_topics (
  id          uuid primary key default gen_random_uuid(),
  site        text not null check (site in ('zerkala', 'pro', 'peregorodki')),
  product     text not null,                 -- зеркала / душевые / перегородки / ...
  title       text not null,                 -- рабочий заголовок статьи
  query       text not null,                 -- главный поисковый запрос (SEO)
  questions   text[] not null default '{}',  -- вопросы, которые задают ИИ-ассистентам (GEO)
  angle       text,                          -- чем статья полезнее того, что уже в выдаче
  social_hook text,                          -- зацепка для поста в Telegram / Instagram
  evidence    text,                          -- откуда тема: запросы, вход с поиска, вопросы клиентов
  priority    int  not null default 3 check (priority between 1 and 5),
  status      text not null default 'new' check (status in ('new', 'taken', 'written', 'rejected')),
  created_at  timestamptz not null default now(),
  taken_at    timestamptz
);
create unique index if not exists content_topics_query_uq on content_topics (site, lower(query));
create index if not exists content_topics_queue_idx on content_topics (status, priority desc, created_at);

create table if not exists content_drafts (
  id             uuid primary key default gen_random_uuid(),
  topic_id       uuid references content_topics(id) on delete set null,
  site           text not null check (site in ('zerkala', 'pro', 'peregorodki')),
  title          text not null,
  slug           text not null,
  description    text,                       -- meta description, до 160 знаков
  article_md     text not null,              -- статья для сайта, Markdown
  faq            jsonb not null default '[]', -- [{q, a}] — блок вопросов для GEO
  telegram_post  text,
  instagram_post text,
  sources        text,                       -- откуда каждая цифра: sites/*/lib/site.ts, прайс
  status         text not null default 'draft'
                 check (status in ('draft', 'edited', 'legal_ok', 'legal_block', 'owner_ok', 'rejected', 'published')),
  author_note    text,
  editor_note    text,                       -- что поправил редактор
  legal_note     text,                       -- вердикт юриста по пунктам
  owner_note     text,
  created_at     timestamptz not null default now(),
  edited_at      timestamptz,
  reviewed_at    timestamptz,
  owner_at       timestamptz,
  published_at   timestamptz
);
create index if not exists content_drafts_status_idx on content_drafts (status, created_at);

create table if not exists photo_edit_jobs (
  id                uuid primary key default gen_random_uuid(),
  media_id          uuid not null unique references montage_media(id) on delete cascade,
  ticket            uuid not null default gen_random_uuid(),
  ticket_expires_at timestamptz not null default now() + interval '3 hours',
  status            text not null default 'taken' check (status in ('taken', 'done', 'rejected', 'failed')),
  product           text,
  caption           text,                    -- подпись по видимому
  alt               text,
  removed           text,                    -- что убрано из кадра
  diff_pct          numeric,                 -- доля сильно изменённых точек, %
  note              text,                    -- почему отбракован / что не вышло
  result_path       text,                    -- marketing-photos/<путь>
  disk_path         text,                    -- копия на Яндекс Диске
  created_at        timestamptz not null default now(),
  done_at           timestamptz
);
create unique index if not exists photo_edit_jobs_ticket_uq on photo_edit_jobs (ticket);

alter table content_topics  enable row level security;
alter table content_drafts  enable row level security;
alter table photo_edit_jobs enable row level security;
-- Политик нет намеренно: service role их обходит, остальным — ничего.
revoke all on content_topics, content_drafts, photo_edit_jobs from anon, authenticated;

insert into storage.buckets (id, name, public)
values ('marketing-photos', 'marketing-photos', false)
on conflict (id) do nothing;

-- Выдать фоторедактору следующие кадры. Берёт готовые объекты без помех в кадре с оценкой
-- «для маркетинга» от 3, лучшие и свежие первыми; изделия — по очереди, чтобы не
-- обрабатывать одни душевые. Кадры, уже взятые раньше (в т.ч. отбракованные), не повторяются.
-- Просроченный билет без результата возвращает кадр в очередь. p_storage_only — только кадры
-- из нашего хранилища (пока на сервере нет токена Яндекс Диска, архив с Диска не отдаётся).
create or replace function photo_editor_take(p_limit int default 3, p_storage_only boolean default false)
returns table (job_id uuid, ticket uuid, media_id uuid, tg_message_id bigint, product text,
               note text, width int, height int, has_storage boolean)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
begin
  delete from photo_edit_jobs j where j.status = 'taken' and j.ticket_expires_at < now();

  return query
  with pool as (
    select m.id, m.tg_message_id, m.classification->>'product' as product,
           m.classification->>'note' as note, m.width, m.height,
           m.storage_path is not null as has_storage,
           row_number() over (partition by m.classification->>'product'
                              order by (m.classification->>'marketing')::int desc, m.taken_at desc) as rn
    from montage_media m
    where m.kind = 'photo' and m.class_status = 'done'
      and m.classification->>'stage' = 'готово'
      and m.classification->>'product' in ('зеркало', 'душевая', 'перегородка', 'ограждение')
      and jsonb_array_length(coalesce(m.classification->'blockers', '[]'::jsonb)) = 0
      and coalesce((m.classification->>'marketing')::int, 0) >= 3
      and (m.storage_path is not null or (not p_storage_only and m.disk_path is not null))
      and not exists (select 1 from photo_edit_jobs j where j.media_id = m.id)
  ), picked as (
    select * from pool order by pool.rn, pool.product limit greatest(1, least(p_limit, 10))
  ), ins as (
    insert into photo_edit_jobs (media_id, product)
    select p.id, p.product from picked p
    returning photo_edit_jobs.id, photo_edit_jobs.ticket, photo_edit_jobs.media_id
  )
  select ins.id, ins.ticket, ins.media_id, p.tg_message_id, p.product, p.note, p.width, p.height, p.has_storage
  from ins join picked p on p.id = ins.media_id;
end $$;

revoke all on function photo_editor_take(int, boolean) from public, anon, authenticated;
