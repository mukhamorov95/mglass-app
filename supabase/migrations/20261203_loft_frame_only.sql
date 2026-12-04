-- Лофт = каркас (решение владельца 03.12.2026):
--   • стекло считают отдельной позицией просчёта — из лофта убраны стекло,
--     закалка, полировка кромки и остекление-сборка;
--   • крепление к стене/полу не считаем вовсе — монтирует другая сторона.
-- Ставки, которые больше ни на что не влияют, не удаляем, а подписываем прямо
-- в справочнике и уводим вниз: ставка, которая ничего не меняет, но выглядит
-- рабочей, — ловушка.
update public.loft_rates set label = 'Анкер + сверловка — НЕ ПРИМЕНЯЕТСЯ (крепление к стене/полу не считаем)', sort = 200 where key = 'anchor_point';
update public.loft_rates set label = 'Шаг креплений к стене/полу — НЕ ПРИМЕНЯЕТСЯ', sort = 201 where key = 'anchor_step_mm';
update public.loft_rates set label = 'Остекление и сборка — НЕ ПРИМЕНЯЕТСЯ (стекло считается отдельно)', sort = 202 where key = 'glazing_m2';
update public.loft_rates set label = 'Остекление и сборка (старая, ₽/стекло) — НЕ ПРИМЕНЯЕТСЯ', sort = 203 where key = 'glazing_glass';
update public.loft_rates set label = 'Отход стекла — НЕ ПРИМЕНЯЕТСЯ (стекло считается отдельно)', sort = 204 where key = 'glass_waste_pct';

-- Модель ценообразования лофта: до сих пор строки не было, маржа и налог
-- приходили из financial_settings (50 % / 12 %), остальное — из запасных
-- констант кода. Числа ниже — ровно те, что действовали до вставки, чтобы цена
-- не изменилась молча. Накладные и резерв брака 0: работы лофта итемизированы
-- построчно (сварка ₽/м², покраска ₽/печку, расходники), процент сверху был бы
-- двойным счётом — calcFactoryLoft их и не применяет.
insert into public.pricing_model_config_v2 (
  product_category,
  factory_overhead_percent, scrap_reserve_percent, packaging_cost_per_m2,
  production_margin_percent, production_tax_percent, transfer_uplift_percent,
  b2b_base_margin_percent, minimum_b2b_margin_after_discount,
  b2c_commercial_costs_percent, b2c_margin_percent, b2c_min_margin_percent, b2c_tax_percent,
  active, notes
) values (
  'loft',
  0, 0, 120,
  50, 12, 10,
  50, 30,
  22, 50, 30, 12,
  true,
  'Лофт-каркас: маржа и налог перенесены из financial_settings (50/12), упаковка и transfer — из запасных констант кода. Накладные и брак 0 — работы итемизированы построчно.'
)
on conflict do nothing;
