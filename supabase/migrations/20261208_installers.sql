-- Кабинет монтажника (docs/installations/INSTALLER_CABINET.md, этап К1).
-- Монтажник = человек, а не бригада: состав бригады меняется от выезда к выезду, в карточке
-- календаря люди перечислены именами («Женя, Арген»). Выезд принадлежит монтажнику, если
-- одно из его имён (aliases) есть в crew_members выезда или в названии бригады из справочника.
-- Вход — обычная учётка приложения с ролью 'installer', связь через user_id.

create table if not exists public.installers (
  id         bigserial primary key,
  name       text not null,                       -- как показывать: «Арген»
  aliases    text[] not null default '{}',        -- как пишут в карточках: {Вова, Владимир}
  user_id    uuid unique references public.users(id) on delete set null,
  phone      text,
  photo_url  text,
  active     boolean not null default true,
  created_at timestamptz not null default now()
);

-- Читает и пишет только сервер (service role): телефоны и связь с учёткой не для браузера.
alter table public.installers enable row level security;

-- «Не закончено» ставит сам монтажник с причиной; закрытие помнит, кто закрыл:
-- 'date' (перенос календаря по дате), 'office', 'installer'.
alter table public.installations
  add column if not exists result_note text,
  add column if not exists closed_by   text;

alter table public.installations drop constraint if exists installations_status_check;
alter table public.installations add constraint installations_status_check
  check (status in ('planned', 'done', 'canceled', 'unfinished'));

-- Всё, что закрыто до появления кабинета, закрыто датой или офисом.
update public.installations set closed_by = case when source = 'gcal' then 'date' else 'office' end
 where status = 'done' and closed_by is null;

-- Люди из карточек календаря на 08.12.2026 (Вова = «Владимир» справочника — допущение,
-- решение 3 MONTAGE_ROUTE.md; правится на экране «Монтажники»).
insert into public.installers (name, aliases)
select v.name, v.aliases from (values
  ('Арген',   array['Арген']),
  ('Женя',    array['Женя', 'Евгений']),
  ('Вова',    array['Вова', 'Владимир']),
  ('Виталий', array['Виталий']),
  ('Лёха',    array['Леха', 'Лёха', 'Алексей'])
) as v(name, aliases)
where not exists (select 1 from public.installers i where i.name = v.name);
