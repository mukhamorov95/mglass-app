-- Причина доделки и рекламации (08.12, «Сократить доделки и рекламации»): замер,
-- производство, монтаж, другое. Отчёт «Где теряем» на экране «Монтажники» считает по ней
-- и по доле монтажей, закрытых с первого раза, по бригадам (lib/installations/faults.ts).
--
-- Обязательность — в коде (форма «Монтажей», MCP create_installation): CHECK «причина
-- обязательна» сломал бы правку старых выездов из календаря, у которых причины нет.
-- Выезды из календаря получают причину строкой «Причина: …» в карточке или вручную.
-- Только добавляет поля, ничего не удаляет. Накатывать ДО деплоя кода: код читает fault_cause.

alter table public.installations
  add column if not exists fault_cause text,
  add column if not exists fault_note  text;

alter table public.installations drop constraint if exists installations_fault_cause_check;
alter table public.installations add constraint installations_fault_cause_check
  check (fault_cause is null or fault_cause in ('measure', 'production', 'install', 'other'));

comment on column public.installations.fault_cause is
  'Причина доделки/рекламации: measure (замер), production (производство), install (монтаж), other. null — не разобрано.';
