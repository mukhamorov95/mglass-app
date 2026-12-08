-- ФП Ф4б (docs/finplan/FINPLAN_ROUTE.md): заявку подаёт любой сотрудник со своей
-- страницы /requests, руководитель согласует, финотдел разносит по фонду.
-- Сотрудник фонда не знает: фонд пуст, пока заявка у руководителя или ждёт
-- разноски; решение комитета без фонда невозможно (проверка ниже).
-- Подача и согласование идут через сервер (/api/finplan/my-requests) — новых
-- политик записи у authenticated нет.

alter table public.payment_requests alter column fund_id drop not null;

alter table public.payment_requests
  add column if not exists approver_id uuid references public.users(id) on delete set null,
  add column if not exists approver_name text,
  add column if not exists manager_by text,
  add column if not exists manager_at timestamptz,
  add column if not exists manager_comment text;

alter table public.payment_requests drop constraint if exists payment_requests_status_check;
alter table public.payment_requests add constraint payment_requests_status_check
  check (status in ('manager','rejected','pending','approved','postponed','cancelled','paid','rework'));

alter table public.payment_requests drop constraint if exists payment_requests_fund_when_decided;
alter table public.payment_requests add constraint payment_requests_fund_when_decided
  check (fund_id is not null or status in ('manager','rejected','pending','cancelled'));

create index if not exists idx_payreq_approver on public.payment_requests (approver_id, status);
create index if not exists idx_payreq_author on public.payment_requests (created_by, created_at desc);
