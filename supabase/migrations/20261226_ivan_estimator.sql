-- Only new or revised inputs enter the queue; installing does not replay old sales.
alter table public.ivan_qualifications
  add column handoff_pending boolean not null default false,
  add column handoff_note text,
  add column handoff_key uuid,
  add column handoff_deal_id bigint references public.deals(id),
  add column handoff_inquiry_id bigint references public.b2b_inquiries(id),
  add column handoff_estimate_id bigint references public.deal_estimates(id);
alter table public.ivan_qualifications alter column handoff_pending set default true;
create function public.ivan_qualification_changed() returns trigger language plpgsql set search_path='' as $$
begin
  if new.based_on_at > old.based_on_at then new.handoff_pending := true; end if;
  return new;
end $$;
create trigger ivan_qualification_changed before update of based_on_at on public.ivan_qualifications
for each row execute function public.ivan_qualification_changed();

alter table public.b2b_inquiries add column ivan_revision uuid,
  add column ivan_questions text[], add column ivan_quote_id bigint references public.b2b_orders(id);
alter table public.b2b_inquiries alter column ivan_revision set default gen_random_uuid();
create function public.ivan_inquiry_changed() returns trigger language plpgsql set search_path='' as $$
begin
  if new.request is distinct from old.request or new.b2b_client_id is distinct from old.b2b_client_id then
    new.ivan_revision := gen_random_uuid();
    new.ivan_questions := null;
    new.ivan_quote_id := null;
  end if;
  return new;
end $$;
create trigger ivan_inquiry_changed before update of request,b2b_client_id on public.b2b_inquiries
for each row execute function public.ivan_inquiry_changed();

-- Pick a target once per qualification. Never attach a conversation to a guessed deal.
create function public.ivan_target(p_contact bigint,p_at timestamptz,p_channel text,p_text text)
returns jsonb language plpgsql set search_path='' as $$
declare q public.ivan_qualifications; c public.contacts; target bigint; ids bigint[];
begin
  select * into strict q from public.ivan_qualifications where contact_id=p_contact for update;
  if q.based_on_at<>p_at or not q.handoff_pending then return null; end if;
  select * into strict c from public.contacts where id=p_contact;
  if p_channel='b2b' and q.handoff_deal_id is null then
    target:=q.handoff_inquiry_id;
    if target is null then
      select i.id into target from public.b2b_inquiries i join public.contact_channels ch
        on ch.kind='avito' and ch.value=i.avito_chat_id
        where ch.contact_id=p_contact and i.status in ('new','answered') order by i.id desc limit 1;
    end if;
    if target is null then
      insert into public.b2b_inquiries(contact_name,source,request,assigned_to)
      values(coalesce(c.name,'Входящие CRM'),'other',p_text,c.owner_user_id) returning id into target;
    else
      update public.b2b_inquiries set request=p_text where id=target and status in ('new','answered') and ivan_quote_id is null;
    end if;
    update public.ivan_qualifications set handoff_inquiry_id=target,handoff_pending=false,handoff_note='Передано сметчику B2B' where contact_id=p_contact;
    return jsonb_build_object('inquiry',target);
  elsif p_channel='b2c' and q.handoff_inquiry_id is null then
    target:=q.handoff_deal_id;
    if target is null then
      select array_agg(id) into ids from public.deals where contact_id=p_contact and archived_at is null and lost_at is null and won_at is null;
      if cardinality(ids)>1 then
        select deal_id into target from public.activities where contact_id=p_contact and direction='in' and occurred_at=p_at and deal_id=any(ids) limit 1;
        if target is null then return jsonb_build_object('question','К какой открытой сделке относится запрос?'); end if;
      else target:=ids[1]; end if;
    end if;
    if target is null then
      insert into public.deals(client_name,contact_id,manager_id,product,phone,address,segment,system_of_record)
      values(coalesce(c.name,'Входящие CRM'),c.id,c.owner_user_id,coalesce(q.product,'')||E'\n'||p_text,coalesce(q.phone,''),case when lower(p_text) like '%самовывоз%' then 'Самовывоз' else '' end,'b2c','app') returning id into target;
    elsif not exists(select 1 from public.deals where id=target and segment='b2c' and archived_at is null and lost_at is null and won_at is null) then
      return jsonb_build_object('question','Проверьте канал и активную сделку для расчёта');
    end if;
    update public.ivan_qualifications set handoff_deal_id=target,handoff_key=coalesce(handoff_key,gen_random_uuid()) where contact_id=p_contact returning * into q;
    return jsonb_build_object('deal',target,'key',q.handoff_key);
  end if;
  return jsonb_build_object('question','Уточните канал: поставка от производства или заказ MGlass под ключ?');
end $$;

-- Fence the input revision and commit the native B2B calculation and its link together.
create function public.ivan_finish_b2b(p_id bigint,p_revision uuid,p_order jsonb,p_questions text[])
returns bigint language plpgsql set search_path='' as $$
declare i public.b2b_inquiries; o public.b2b_orders; dest bigint;
begin
  select * into strict i from public.b2b_inquiries where id=p_id for update;
  if i.ivan_quote_id is not null then return i.ivan_quote_id; end if;
  if i.ivan_revision is distinct from p_revision or p_revision is null or i.status not in ('new','answered') or i.b2b_order_id is not null then return null; end if;
  if p_order is not null then
    select * into o from jsonb_populate_record(null::public.b2b_orders,p_order);
    insert into public.b2b_orders(client_id,client_name,discount_percent,margin_percent,items,total_area,total_weight,total_cost_net,total_cost_vat,total_sale_inc_vat,total_after_discount,notes,created_by,created_by_name)
    values(i.b2b_client_id,coalesce((select name from public.b2b_clients where id=i.b2b_client_id),i.company,i.contact_name,'Заявка '||i.id),o.discount_percent,o.margin_percent,o.items,o.total_area,o.total_weight,o.total_cost_net,o.total_cost_vat,o.total_sale_inc_vat,o.total_after_discount,
      jsonb_build_object('status','quote','quote_date',now(),'ivan_inquiry_id',i.id)::text,i.assigned_to,'Иван · сметчик') returning id into dest;
  end if;
  update public.b2b_inquiries set ivan_quote_id=dest,ivan_questions=p_questions where id=p_id;
  return dest;
end $$;
revoke all on function public.ivan_target(bigint,timestamptz,text,text),public.ivan_finish_b2b(bigint,uuid,jsonb,text[]) from public,anon,authenticated;
grant execute on function public.ivan_target(bigint,timestamptz,text,text),public.ivan_finish_b2b(bigint,uuid,jsonb,text[]) to service_role;

-- Append follow-up details with the row locked, preserving concurrent messages.
create function public.ivan_append_inquiry(p_id bigint,p_text text,p_at timestamptz)
returns void language sql set search_path='' as $$
  update public.b2b_inquiries set request=case when ivan_quote_id is null and b2b_order_id is null
    then concat_ws(E'\n',nullif(request,''),nullif(trim(p_text),'')) else request end,
    last_message_at=greatest(last_message_at,p_at) where id=p_id;
$$;
revoke all on function public.ivan_append_inquiry(bigint,text,timestamptz) from public,anon,authenticated;
grant execute on function public.ivan_append_inquiry(bigint,text,timestamptz) to service_role;
