alter table public.admin_orders
  add column if not exists request_type text not null default 'catalogue'
    check (request_type in ('catalogue', 'typed'));

create or replace function public.create_customer_text_request(
  p_name text,
  p_email text,
  p_phone text,
  p_school text,
  p_location text,
  p_request text
)
returns table (order_id uuid, customer_id uuid, total_amount numeric)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order_id uuid;
  v_customer_id uuid;
  v_total_amount numeric;
begin
  if nullif(trim(p_request), '') is null or char_length(trim(p_request)) > 2000 then
    raise exception 'Describe the books you need in 2,000 characters or fewer.';
  end if;

  select created.order_id, created.customer_id, created.total_amount
  into v_order_id, v_customer_id, v_total_amount
  from public.create_customer_order(
    p_name,
    p_email,
    p_phone,
    p_school,
    p_location,
    trim(p_request),
    jsonb_build_array(jsonb_build_object(
      'book_id', null,
      'book_title', 'Typed book request - awaiting itemization',
      'quantity', 1,
      'unit_price', 0,
      'discount_percent', 0
    )),
    0
  ) as created;

  update public.admin_orders
  set order_source = 'customer',
      pricing_status = 'pending',
      request_type = 'typed'
  where id = v_order_id;

  return query select v_order_id, v_customer_id, v_total_amount;
end;
$$;

create or replace function public.admin_itemize_customer_text_request(
  p_order_id uuid,
  p_items jsonb
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_customer_id uuid;
  v_notes text;
begin
  select customer_id, notes
  into v_customer_id, v_notes
  from public.admin_orders
  where id = p_order_id
    and request_type = 'typed'
    and pricing_status = 'pending'
    and supply_status = 'yet_to_supply'
  for update;

  if not found then raise exception 'Typed request was not found or is no longer editable.'; end if;
  if v_customer_id is null then raise exception 'Customer profile was not found for this request.'; end if;

  perform public.replace_customer_order_items(
    p_order_id,
    v_customer_id,
    p_items,
    v_notes,
    true
  );

  update public.admin_orders
  set request_type = 'catalogue'
  where id = p_order_id;

  return true;
end;
$$;

revoke all on function public.create_customer_text_request(text, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.admin_itemize_customer_text_request(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.create_customer_text_request(text, text, text, text, text, text) to service_role;
grant execute on function public.admin_itemize_customer_text_request(uuid, jsonb) to service_role;

notify pgrst, 'reload schema';
