-- Д4 (docs/intake/INTAKE_ROUTE.md): скидка клиента меняется со следом.
--
-- Право уже стоит: trg_guard_b2b_client_money пускает только менеджера и владельца
-- и не даёт превысить собственный лимит. Чего не было — следа: в activity_log по
-- b2b_clients не было ни одной записи, а скидка карточки действует сразу на все
-- будущие просчёты этого клиента.

-- Причина лежит в самой карточке, а не отдельной таблицей: тогда она попадает в тот
-- же UPDATE и тот же diff журнала, что и новое значение, — автор, «было → стало» и
-- причина оказываются одной записью, которую нельзя разорвать.
alter table public.b2b_clients add column if not exists discount_reason text;

comment on column public.b2b_clients.discount_reason is
  'Причина последнего изменения скидки, значение из lib/b2b/discountChange.ts. NULL — скидка не менялась с 02.12.2026.';

-- Триггер только на эту колонку: UPDATE OF срабатывает лишь когда она есть в SET,
-- а audit_change сам возвращает null, если ничего не изменилось. Повесить audit_change
-- на всю таблицу нельзя — экран CRM трогает crm_status и crm_next_contact постоянно,
-- и журнал бы захлебнулся.
-- Аргументы: ключ записи для подписи — name; дополнительно пропускаем служебные поля.
drop trigger if exists trg_audit_b2b_client_discount on public.b2b_clients;
create trigger trg_audit_b2b_client_discount
  after insert or update of discount_percent on public.b2b_clients
  for each row execute function public.audit_change('name', 'crm_score,crm_next_contact');
