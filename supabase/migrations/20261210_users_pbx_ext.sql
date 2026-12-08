-- CRM: внутренний номер АТС у сотрудника. Кнопка «Позвонить» звонит с номера того,
-- кто нажал: АТС сначала звонит ему, потом набирает клиента. Применена 07.12.
alter table public.users add column if not exists pbx_ext text;
comment on column public.users.pbx_ext is 'Внутренний номер АТС OnlinePBX: с него идёт звонок кнопкой «Позвонить» в CRM';
