-- Serialize competing requests for the same deal. Completed requests keep their client key.
alter table public.deal_estimates add column if not exists request_key uuid;
create unique index if not exists deal_estimates_request_key on public.deal_estimates(deal_id,request_key);

-- Each submitted key stays associated with the row, including coalesced requests.
create table if not exists public.deal_estimate_requests (
  deal_id bigint not null,
  request_key uuid not null,
  estimate_id bigint not null references public.deal_estimates(id) on delete cascade,
  primary key (deal_id, request_key)
);
alter table public.deal_estimate_requests enable row level security;
revoke all on public.deal_estimate_requests from public, anon, authenticated;
grant select,insert on public.deal_estimate_requests to service_role;

create or replace function public.enqueue_deal_estimate(p_deal bigint, p_key uuid, p_row jsonb)
returns setof public.deal_estimates language plpgsql security invoker set search_path = '' as $$
declare e public.deal_estimates; r public.deal_estimates;
begin
  perform pg_advisory_xact_lock(p_deal);
  select de.* into e from public.deal_estimate_requests req join public.deal_estimates de on de.id=req.estimate_id
    where req.deal_id=p_deal and req.request_key=p_key;
  if found then return next e; return; end if;
  select * into r from jsonb_populate_record(null::public.deal_estimates,p_row);
  select * into e from public.deal_estimates where deal_id=p_deal and status in ('questions','requested')
    order by id desc limit 1 for update;
  if not found then
    insert into public.deal_estimates(deal_id,request_key,brief,missing,request_note,requested_by,requested_by_name,agent_fired_at)
      values(p_deal,p_key,r.brief,r.missing,r.request_note,r.requested_by,r.requested_by_name,now()) returning * into e;
  elsif e.agent_run_at is null then
    update public.deal_estimates set brief=r.brief,missing=r.missing,request_note=r.request_note,
      requested_by=r.requested_by,requested_by_name=r.requested_by_name,updated_at=now() where id=e.id returning * into e;
  end if;
  if p_key is not null then
    insert into public.deal_estimate_requests(deal_id,request_key,estimate_id) values(p_deal,p_key,e.id);
  end if;
  return next e;
end $$;

-- Fence a stale worker and commit the draft and the estimate in a single transaction.
create or replace function public.finish_deal_estimate(p_id bigint,p_deal bigint,p_claim timestamptz,p_result jsonb,p_kp jsonb)
returns setof public.deal_estimates language plpgsql security invoker set search_path = '' as $$
declare e public.deal_estimates; r public.deal_estimates; k public.commercial_proposals; kid bigint;
begin
  select * into strict e from public.deal_estimates where id=p_id and deal_id=p_deal for update;
  if e.status not in ('requested','questions') or e.agent_run_at is distinct from p_claim
     or p_claim < now() - interval '20 minutes' then raise exception 'Заявка уже обработана или передана другому исполнителю'; end if;
  select * into r from jsonb_populate_record(null::public.deal_estimates,p_result);
  if p_kp is not null then
    select * into k from jsonb_populate_record(null::public.commercial_proposals,p_kp);
    insert into public.commercial_proposals(number,client_name,items,subtotal,total,content,photos,manager_id,manager_name,status,deal_id)
      values(k.number,k.client_name,k.items,k.subtotal,k.total,k.content,'[]',k.manager_id,k.manager_name,'draft',p_deal) returning id into kid;
  end if;
  return query update public.deal_estimates set status=case when kid is null then 'estimated' else 'kp_draft' end,
    kp_id=kid,lines=r.lines,items=r.items,cost=r.cost,price_target=r.price_target,price_min=r.price_min,
    margin_target=r.margin_target,margin_min=r.margin_min,rates_as_of=r.rates_as_of,estimate_note=r.estimate_note,
    estimated_by=r.estimated_by,estimated_at=now(),updated_at=now() where id=p_id returning *;
end $$;
revoke all on function public.enqueue_deal_estimate(bigint,uuid,jsonb), public.finish_deal_estimate(bigint,bigint,timestamptz,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.enqueue_deal_estimate(bigint,uuid,jsonb), public.finish_deal_estimate(bigint,bigint,timestamptz,jsonb,jsonb) to service_role;
