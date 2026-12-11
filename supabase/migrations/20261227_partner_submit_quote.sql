-- Only the server endpoint with a verified partner membership can submit a quote.
create function public.partner_submit_quote(p_order bigint, p_client bigint, p_version timestamptz, p_review jsonb, p_ai_review jsonb)
returns text language plpgsql set search_path = public as $$
declare
  current_order public.b2b_orders%rowtype;
  n jsonb;
  history jsonb;
  at_time timestamptz := (p_review->>'requested_at')::timestamptz;
begin
  select * into current_order from public.b2b_orders where id = p_order and client_id = p_client for update;
  if not found then return 'missing'; end if;
  if current_order.launched_at is not null then return 'locked'; end if;
  n := coalesce(nullif(current_order.notes, ''), '{}')::jsonb;
  if n->>'status' = 'pending_approval' then return 'already'; end if;
  if coalesce(n->>'status', '') not in ('', 'quote') or current_order.updated_at is distinct from p_version then return 'locked'; end if;
  history := case when jsonb_typeof(n->'status_history') = 'array' then n->'status_history' else '[]'::jsonb end;
  n := n || jsonb_build_object('review', p_review, 'status', 'pending_approval', 'submitted_by_partner_at', at_time,
    'status_history', history || jsonb_build_object('from', 'quote', 'to', 'pending_approval', 'date', at_time, 'by', 'partner'));
  if p_ai_review is not null then n := n || jsonb_build_object('ai_review', p_ai_review); end if;
  update public.b2b_orders set notes = n::text, updated_at = at_time where id = p_order;
  return 'submitted';
end;
$$;

-- An acknowledgement only updates the notification bit of that particular review.
create function public.partner_review_notified(p_order bigint, p_requested text)
returns void language sql set search_path = public as $$
  update public.b2b_orders set notes = jsonb_set(notes::jsonb, '{review,telegram}', 'true')::text
    where id = p_order and notes::jsonb #>> '{review,requested_at}' = p_requested;
$$;
revoke all on function public.partner_submit_quote(bigint,bigint,timestamptz,jsonb,jsonb), public.partner_review_notified(bigint,text) from public, anon, authenticated;
grant execute on function public.partner_submit_quote(bigint,bigint,timestamptz,jsonb,jsonb), public.partner_review_notified(bigint,text) to service_role;
