-- Заявка → заказ (DEMAND_ANALYSIS.md, «Как мерить, что приводит заказы»): без связи с заказом
-- объявления Авито сравниваются только по обращениям, а обращение и деньги — не одно и то же.
-- Один заказ на заявку: первый заказ клиента из этой заявки. Повторные заказы клиента идут
-- через карточку клиента, а не через заявку.
alter table public.b2b_inquiries
  add column if not exists b2b_order_id integer references public.b2b_orders(id) on delete set null;

create index if not exists b2b_inquiries_order_idx on public.b2b_inquiries (b2b_order_id)
  where b2b_order_id is not null;
