-- Владелец 08.12: «Арген и Женя — одна монтажная бригада, Вова — другая».
-- Человек ↔ бригада справочника: рейтинг считается и по людям, и по бригадам.
-- Id бригад — из справочника прода (1 «Женя, Арген», 2 «Владимир»). Фаррух — новый человек
-- из карточек ноября–декабря (пишут «Фаррух» и «Фарух»), бригада не назначена.
alter table public.installers add column if not exists crew_id bigint references public.installation_crews(id) on delete set null;
update public.installers set crew_id = 1 where name in ('Арген', 'Женя') and crew_id is null;
update public.installers set crew_id = 2 where name = 'Вова' and crew_id is null;
insert into public.installers (name, aliases)
select 'Фаррух', array['Фаррух', 'Фарух'] where not exists (select 1 from public.installers where name = 'Фаррух');
