-- Честная себестоимость зеркал (владелец 09.12.2026, тред «Выверить расчёт зеркал с подсветкой»).
-- Металлическая рама — отдельная позиция от зеркала, на одно зеркало: металл ~1 000 ₽ (с запасом),
-- резка на ЧПУ у соседей ~1 000 ₽, сварка — газ и расходники до 1 000 ₽, покраска RAL ~4 000 ₽.
-- Работа сварщика и сборка — оклад: строки остаются для справки, движок их в себестоимость
-- заказа не кладёт (lib/mirror/mirrorQuote.ts).
-- Подложка Ивана — за штуку, минимум 1 500 ₽; надбавка за сложную (круглую) форму — 600 ₽.
-- Подгонка зеркала под металлическую раму: 250 ₽ прямоугольное, 500 ₽ криволинейное (сверх надбавки за форму).

update public.mirror_frame_rates set value = 1000, unit = '₽/зеркало', label = 'Металл на раму (лист, с запасом)' where key = 'metal';
update public.mirror_frame_rates set value = 1000, unit = '₽/зеркало', label = 'Резка на ЧПУ (подряд у соседей)' where key = 'cutting';
update public.mirror_frame_rates set value = 4000, unit = '₽/зеркало', label = 'Покраска порошковая RAL' where key = 'painting';
update public.mirror_frame_rates set label = 'Сварка (работа) — оклад, не в себестоимости' where key = 'welding';
update public.mirror_frame_rates set label = 'Сборка зеркала в раме — оклад, не в себестоимости' where key = 'assembly';

insert into public.mirror_frame_rates (key, label, unit, value, sort) values
  ('frame_consumables', 'Сварка: газ, проволока, расходники', '₽/зеркало', 1000, 35),
  ('substrate_min',     'Подложка (Иван) — минимум за штуку, круг и овал', '₽/шт', 1500, 60),
  ('shape_complex',     'Надбавка за сложную форму (круг, овал)', '₽/шт', 600, 70),
  ('fit_rect',          'Подгонка зеркала под металлическую раму — прямоугольное', '₽/шт', 250, 80),
  ('fit_curved',        'Подгонка зеркала под металлическую раму — криволинейное', '₽/шт', 500, 90)
on conflict (key) do update set value = excluded.value, label = excluded.label, unit = excluded.unit;

-- Комплектующие подсветки — по последним счетам поставщика (владелец прислал счета за полгода, 09.12.2026):
-- № 192 от 11.06, № 332 от 28.07, № 413 от 18.08, № 313 от 31.08, № 31 от 04.12.2026. Цена — последняя закупка.
-- 4500K 12V — последняя закупка 88 ₽ (31.08), совпадает со справочником; 24V ленты (91) и 24V БП (260/452),
-- 100W 12V (439), двойной сенсор (261) тоже совпадают — их не трогаем.
update public.mirror_lighting_components set cost_price = 84,  price_updated_at = now() where active and name = 'LUX 2835 120LED 9,6 Вт/м 12V тёплая 3000K IP20';           -- 84 (04.12), было 88
update public.mirror_lighting_components set cost_price = 153, price_updated_at = now() where active and name = 'Блок питания 48 Вт 12V КАРАНДАШ негерм. узкий IP20';        -- 153 (11.06), было 161
update public.mirror_lighting_components set cost_price = 260, price_updated_at = now() where active and name = 'Блок питания 72 Вт 12V КАРАНДАШ негерм. узкий IP20';        -- 260 (04.12), было 263
update public.mirror_lighting_components set cost_price = 72,  price_updated_at = now() where active and name = 'Накладной алюминиевый профиль 16×7 мм с рассеивателем';    -- 72 (04.12), было 75

insert into public.mirror_lighting_components (component_type, name, voltage, color_temp, power_per_meter, max_power, cost_price, unit, pack_length_m, sort_order, active, price_updated_at)
select v.*, now() from (values
  ('sensor',    '12/24V выключатель НА ВЗМАХ для зеркал, хромированная головка (EL-JHL-L201)', null::int, null::int, null::numeric, null::int, 446::numeric, 'шт', null::numeric, 30, true),
  ('led_strip', 'LUX 3014 240LED 24 Вт/м 12V тёплая 3000K IP20', 12, 3000, 24, null, 152, 'пог.м', 5, 16, true),
  ('led_strip', 'LUX COB 512 диод/м 9 Вт/м 12V тёплая 3000K IP33', 12, 3000, 9, null, 112, 'пог.м', 5, 17, true),
  ('led_strip', 'LUX COB 512 диод/м 9 Вт/м 12V нейтральная 4500K IP33', 12, 4500, 9, null, 112, 'пог.м', 5, 18, true),
  ('heating',   'Подогрев для зеркал 220V, 200×300 мм, провод 60 см', 220, null, null, null, 106, 'шт', null, 12, true)
) as v(component_type, name, voltage, color_temp, power_per_meter, max_power, cost_price, unit, pack_length_m, sort_order, active)
where not exists (select 1 from public.mirror_lighting_components c where c.name = v.name);
