-- Честная себестоимость зеркал (владелец 09.12.2026, тред «Выверить расчёт зеркал с подсветкой»).
-- Рама: металл ~4 000 ₽ и покраска RAL ~4 000 ₽ на зеркало плюс расходники рамы (цену расходников
-- заводит владелец: пока 0 — расчёт рамы помечается неполным, а не считается без них).
-- Резка, сварка и сборка — свои люди на окладе: строки остаются для справки, движок их в
-- себестоимость заказа не кладёт (lib/mirror/mirrorQuote.ts).
-- Подложка Ивана — за штуку, минимум 1 500 ₽; надбавка за сложную (круглую) форму — 600 ₽.

update public.mirror_frame_rates set value = 4000, unit = '₽/зеркало', label = 'Металл на раму (в среднем на зеркало)' where key = 'metal';
update public.mirror_frame_rates set unit = '₽/зеркало', label = 'Покраска порошковая RAL' where key = 'painting';
update public.mirror_frame_rates set label = 'Резка / раскрой полос — оклад, не в себестоимости' where key = 'cutting';
update public.mirror_frame_rates set label = 'Сварка каркаса — оклад, не в себестоимости' where key = 'welding';
update public.mirror_frame_rates set label = 'Сборка зеркала в раме — оклад, не в себестоимости' where key = 'assembly';

insert into public.mirror_frame_rates (key, label, unit, value, sort) values
  ('frame_consumables', 'Расходники рамы (крепёж, грунт, абразив)', '₽/зеркало', 0, 45),
  ('substrate_min',     'Подложка (Иван) — минимум за штуку, круг и овал', '₽/шт', 1500, 60),
  ('shape_complex',     'Надбавка за сложную форму (круг, овал)', '₽/шт', 600, 70)
on conflict (key) do nothing;
