-- Замеры из AmoCRM: сделка встала на «Замер назначен» → заявка на замер в приложении
-- (cron /api/cron/amo-measure-sync). До этого заявки заводили только руками, и за
-- 30 дней до 08.12 в приложении было 0 замеров при 37 назначенных в книге продаж.
--
-- amo_lead_id — сделка amo; amo_event_id — событие смены этапа, по которому заявка
-- создана; amo_done_event_id — событие «Замер проведён», которым она закрыта.
-- Уникальность событий — защита от повторного прогона: одно событие → одно действие.

alter table public.measure_requests add column if not exists amo_lead_id bigint;
alter table public.measure_requests add column if not exists amo_event_id text;
alter table public.measure_requests add column if not exists amo_done_event_id text;

create unique index if not exists uq_measure_requests_amo_event
  on public.measure_requests(amo_event_id) where amo_event_id is not null;
create unique index if not exists uq_measure_requests_amo_done_event
  on public.measure_requests(amo_done_event_id) where amo_done_event_id is not null;
create index if not exists idx_measure_requests_amo_lead
  on public.measure_requests(amo_lead_id) where amo_lead_id is not null;
