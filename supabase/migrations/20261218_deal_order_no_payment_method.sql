-- Карточка сделки (08.12, владелец): № заказа над именем клиента; у оплаты — способ
-- (наличные / расчётный счёт / по ссылке / на карту) и договор, который она гасит:
-- у одного клиента бывает несколько договоров. Номер заказа не генерируется — вписывается.
alter table public.deals add column if not exists order_no text;
alter table public.deal_payments add column if not exists method text;
alter table public.deal_payments add column if not exists contract_id bigint references public.contracts(id) on delete set null;
create index if not exists deal_payments_contract_idx on public.deal_payments(contract_id);
