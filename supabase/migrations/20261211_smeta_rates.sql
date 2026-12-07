-- Справочник сметчика: ставки расчёта цены и маржи по юрлицам (ИП — розница, ООО — опт).
-- Решения владельца 07.12.2026, план docs/smetchik/PLAN.md (этап 2). Читает lib/smeta/ratesStore.ts,
-- правится в /cfo/smeta-rates. Пока таблицу не читает ни один калькулятор: цена клиента не меняется.
--
-- base — от чего считается ставка: rub (₽), check (% чека с НДС), revenue_ex_vat (% выручки без НДС),
-- ratio (доля). Финдеталь — только CFO (инвариант WORKING_RULES §1.3): клиентских политик нет,
-- читают и пишут серверные маршруты после проверки роли.
create table if not exists smeta_rates (
  entity     text not null check (entity in ('ip', 'ooo')),
  key        text not null,
  label      text not null,
  unit       text not null,
  base       text not null check (base in ('rub', 'check', 'revenue_ex_vat', 'ratio')),
  value      numeric not null check (value >= 0),
  sort       int  not null default 100,
  source     text,
  review     text,
  updated_at timestamptz not null default now(),
  updated_by text,
  primary key (entity, key)
);

create or replace function smeta_rates_touch() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists smeta_rates_touch on smeta_rates;
create trigger smeta_rates_touch before update on smeta_rates
  for each row execute function smeta_rates_touch();

alter table smeta_rates enable row level security;
revoke all on smeta_rates from anon, authenticated;

-- История правок: ставка меняет цену, поэтому «кто и когда» хранится, а не только последнее значение.
create table if not exists smeta_rates_log (
  id         bigserial primary key,
  entity     text not null,
  key        text not null,
  old_value  numeric,
  new_value  numeric not null,
  changed_by text,
  changed_at timestamptz not null default now()
);
alter table smeta_rates_log enable row level security;
revoke all on smeta_rates_log from anon, authenticated;

insert into smeta_rates (entity, key, label, unit, base, value, sort, source, review) values
  ('ip',  'vat_pct',              'НДС в чеке',                         '%',   'revenue_ex_vat', 5,    10, 'владелец 07.12.2026', null),
  ('ip',  'turnover_tax_pct',     'УСН с нового рубля (6% − вычет взносов)', '%', 'revenue_ex_vat', 3, 11, 'владелец 07.12.2026: итого 7,62% чека', 'проверить, покрывают ли взносы половину УСН'),
  ('ip',  'manager_pct',          'Менеджер',                           '%',   'check', 2,    20, 'владелец 07.12.2026', null),
  ('ip',  'realization_pct',      'Отдел реализации',                   '%',   'check', 3,    21, 'cfo_settings.order_funds 01.10.2026', null),
  ('ip',  'partner_pct',          'Партнёр (резерв)',                   '%',   'check', 3,    22, 'cfo_settings.order_funds 01.10.2026', null),
  ('ip',  'partner_known_pct',    'Партнёр известный',                  '%',   'check', 10,   23, 'cfo_settings.order_funds 01.10.2026', null),
  ('ip',  'acquiring_pct',        'Эквайринг',                          '%',   'check', 0,    24, 'не задан', 'вписать ставку по договору'),
  ('ip',  'other_pct',            'Прочие',                             '%',   'check', 1,    25, 'cfo_settings.order_funds 01.10.2026', null),
  ('ip',  'measure_per_visit',    'Замер, выезд',                       '₽',   'rub',   2500, 30, 'владелец 07.12.2026', null),
  ('ip',  'measure_conversion',   'Замер → продажа',                    'доля','ratio', 0.8,  31, 'владелец 07.12.2026: 80% и выше', 'раз в квартал по факту'),
  ('ip',  'drawing_per_shower',   'Чертёж конструктора',                '₽',   'rub',   1500, 32, 'cfo_settings.order_funds 01.10.2026', null),
  ('ip',  'install_per_glass',    'Монтаж, за стекло',                  '₽',   'rub',   4500, 33, 'cfo_settings.order_funds 01.10.2026', null),
  ('ip',  'delivery_moscow',      'Доставка по Москве, за заказ',       '₽',   'rub',   3500, 34, 'cfo_settings.order_funds 01.10.2026', null),
  ('ip',  'delivery_region',      'Доставка по Подмосковью, за заказ',  '₽',   'rub',   5000, 35, 'cfo_settings.order_funds 01.10.2026', null),
  ('ip',  'margin_target',        'Маржа — цель, изделия',              '%',   'revenue_ex_vat', 40, 40, 'владелец 07.12.2026', null),
  ('ip',  'margin_target_install','Маржа — цель, монтаж',               '%',   'revenue_ex_vat', 25, 41, 'владелец 07.12.2026: 25–30%', null),
  ('ip',  'margin_target_delivery','Маржа — цель, доставка',            '%',   'revenue_ex_vat', 25, 42, 'владелец 07.12.2026: 25–30%', null),
  ('ip',  'margin_min',           'Маржа — минимум',                    '%',   'revenue_ex_vat', 30, 43, 'владелец 07.12.2026', null),
  ('ip',  'margin_floor',         'Маржа — пол (только с согласия владельца)', '%', 'revenue_ex_vat', 25, 44, 'владелец 07.12.2026', null),
  ('ooo', 'vat_pct',              'НДС',                                '%',   'revenue_ex_vat', 22, 10, 'ОСНО', null),
  ('ooo', 'turnover_tax_pct',     'Налог с оборота',                    '%',   'revenue_ex_vat', 0,  11, 'ОСНО: налог на прибыль не переменный', null),
  ('ooo', 'model_tax_load_pct',   'Налоговая нагрузка для финмодели',   '%',   'check', 9.9,  12, 'НДС к уплате 429 953 ₽ / оборот 4 352 023 ₽, 30 дней до 15.09.2026', 'раз в квартал по факту за 90 дней'),
  ('ooo', 'manager_pct',          'Менеджер',                           '%',   'check', 1,    20, 'владелец 07.12.2026', null),
  ('ooo', 'acquiring_pct',        'Эквайринг',                          '%',   'check', 0,    24, 'не задан', 'вписать ставку по договору'),
  ('ooo', 'deferral_annual_pct',  'Стоимость денег для отсрочки, годовых', '%', 'ratio', 0,  26, 'не задан', 'вписать ставку'),
  ('ooo', 'margin_target',        'Маржа — цель, изделия',              '%',   'revenue_ex_vat', 40, 40, 'владелец 07.12.2026', null),
  ('ooo', 'margin_target_install','Маржа — цель, монтаж',               '%',   'revenue_ex_vat', 25, 41, 'владелец 07.12.2026: 25–30%', null),
  ('ooo', 'margin_target_delivery','Маржа — цель, доставка',            '%',   'revenue_ex_vat', 25, 42, 'владелец 07.12.2026: 25–30%', null),
  ('ooo', 'margin_min',           'Маржа — минимум',                    '%',   'revenue_ex_vat', 30, 43, 'владелец 07.12.2026', null),
  ('ooo', 'margin_floor',         'Маржа — пол (только с согласия владельца)', '%', 'revenue_ex_vat', 25, 44, 'владелец 07.12.2026', null)
on conflict (entity, key) do nothing;
