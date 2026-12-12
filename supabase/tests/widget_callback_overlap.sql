begin;
create temp table site_leads(id bigint, deal_id bigint,source text,crm_status text,callback_request_id uuid,callback_claimed_at timestamptz,crm_task_id bigint);
create temp table deals(id bigint,manager_id bigint,archived_at timestamptz,lost_at timestamptz,won_at timestamptz);
create temp table users(id bigint,pbx_ext text,active boolean);
create temp table deal_tasks(id bigint,deal_id bigint,done_at timestamptz,assignee bigint);
insert into users values (1,'103',true);
insert into deals values(1,1),(2,1);
insert into deal_tasks values(1,1,null,1),(2,2,null,1);
insert into site_leads values(1,1,'widget-pro','ready',gen_random_uuid(),null,1),(2,1,'widget-zerkala','ready',gen_random_uuid(),null,1),(3,2,'widget-pro','ready',gen_random_uuid(),null,2);
do $fixture$ begin
  execute replace(pg_get_functiondef('public.claim_site_callback(bigint)'::regprocedure),'public.','pg_temp.');
end $fixture$;
do $test$
begin
if pg_temp.claim_site_callback(1) is distinct from '103' then raise exception 'first'; end if;
if pg_temp.claim_site_callback(2) is not null then raise exception 'overlap'; end if;
if pg_temp.claim_site_callback(3) is distinct from '103' then raise exception 'unrelated'; end if;
update site_leads set callback_claimed_at=now()-interval '91 seconds' where id=1;
if pg_temp.claim_site_callback(1) is not null then raise exception 'replay'; end if;
if pg_temp.claim_site_callback(2) is distinct from '103' then raise exception 'expired'; end if;
end $test$;
rollback;
