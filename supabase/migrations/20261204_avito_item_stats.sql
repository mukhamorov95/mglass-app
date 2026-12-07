-- Статистика объявлений Авито по дням (владелец 04.12.2026: «смотреть статистику, чтобы
-- улучшать показатели и количество обращений»).
--
-- Зачем копить у себя, если цифры и так есть в кабинете. В кабинете видно «за 30 дней»
-- одним числом и без истории: что было до публикации новой партии объявлений и что стало
-- после, там уже не спросить. Сравнение «до и после» — единственный способ понять, за что
-- стоит платить, поэтому день складывается в строку и остаётся навсегда.
--
-- Ключ — кабинет + объявление + дата. Кабинета два: GLASMEN (B2B) и M GLASS (розница),
-- ключи у них разные, и сводить их в одну строку нельзя. Сейчас собирается GLASMEN.

create table if not exists public.avito_item_stats (
  -- 'glasmen' — производство B2B, 'mglass' — розница. Не id кабинета: id меняется при
  -- пересоздании аккаунта, а имя контура — нет.
  account        text   not null check (account in ('glasmen', 'mglass')),
  item_id        bigint not null,
  date           date   not null,
  uniq_views     integer not null default 0,
  uniq_contacts  integer not null default 0,
  uniq_favorites integer not null default 0,
  updated_at     timestamptz not null default now(),
  primary key (account, item_id, date)
);

create index if not exists avito_item_stats_account_date_idx
  on public.avito_item_stats (account, date desc);

-- Снимок объявлений: заголовок, статус и цена на момент последнего сбора. Нужен, чтобы
-- экран показывал название рядом с цифрами, не дёргая API Авито на каждый показ страницы,
-- и чтобы снятое объявление не исчезало из истории вместе со своими числами.
create table if not exists public.avito_items (
  account    text   not null check (account in ('glasmen', 'mglass')),
  item_id    bigint not null,
  title      text,
  status     text,
  price      numeric,
  url        text,
  category   text,
  -- Когда объявление последний раз встретилось в кабинете. Пропало из выдачи — значение
  -- замирает, и по нему видно, что карточки больше нет.
  seen_at    timestamptz not null default now(),
  primary key (account, item_id)
);

-- Пишет и читает только сервер: сбор идёт сервис-ключом из крона, экран маркетинга
-- читает после проверки роли в requireMarketing(). RLS включён без политик — для anon и
-- браузерного клиента таблиц как будто нет.
alter table public.avito_item_stats enable row level security;
alter table public.avito_items      enable row level security;

comment on table public.avito_item_stats is
  'Просмотры, обращения и избранное по объявлению Авито за день. Собирает /api/cron/avito-stats';
comment on table public.avito_items is
  'Снимок объявлений кабинета Авито: заголовок, статус, цена, ссылка';
