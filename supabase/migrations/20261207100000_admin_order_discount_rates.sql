create or replace function public.finalize_customer_order_pricing(
  p_order_id uuid,
  p_items jsonb
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_item jsonb;
  v_item_id uuid;
  v_unit_price numeric(10, 2);
  v_discount numeric(5, 2);
  v_order_discount numeric(5, 2);
  v_updated integer;
  v_total numeric(10, 2);
  v_first_title text;
  v_first_book_id text;
  v_first_unit_price numeric(10, 2);
  v_amount_paid numeric(10, 2);
begin
  select amount_paid into v_amount_paid
  from public.admin_orders
  where id = p_order_id
  for update;
  if not found then raise exception 'Order was not found.'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'Pricing details are required.';
  end if;
  if jsonb_array_length(p_items) < 1 then
    raise exception 'Pricing details are required.';
  end if;
  if jsonb_array_length(p_items) <> (
    select count(*) from public.admin_order_items where order_id = p_order_id
  ) or (
    select count(distinct item->>'id') from jsonb_array_elements(p_items) as rows(item)
  ) <> jsonb_array_length(p_items) then
    raise exception 'Pricing must be provided for every order line exactly once.';
  end if;

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_item_id := (v_item->>'id')::uuid;
    v_unit_price := (v_item->>'unit_price')::numeric;
    v_discount := coalesce((v_item->>'discount_percent')::numeric, 0);
    if v_unit_price is null or v_unit_price < 0 then
      raise exception 'Each book needs a valid price.';
    end if;
    if v_discount not in (0, 10, 15, 20, 25) then
      raise exception 'Choose a discount of 0, 10, 15, 20, or 25 percent.';
    end if;
    if v_order_discount is null then
      v_order_discount := v_discount;
    elsif v_order_discount <> v_discount then
      raise exception 'Use one discount rate for the whole order.';
    end if;

    update public.admin_order_items i
    set unit_price = v_unit_price,
        discount_percent = v_discount,
        line_total = round(i.quantity * v_unit_price * (1 - v_discount / 100), 2)
    where i.id = v_item_id and i.order_id = p_order_id;
    get diagnostics v_updated = row_count;
    if v_updated <> 1 then raise exception 'An order item was not found.'; end if;
  end loop;

  select
    sum(i.line_total),
    (array_agg(i.book_title order by i.created_at asc))[1],
    (array_agg(i.book_id order by i.created_at asc))[1],
    (array_agg(i.unit_price order by i.created_at asc))[1]
  into v_total, v_first_title, v_first_book_id, v_first_unit_price
  from public.admin_order_items i
  where i.order_id = p_order_id;

  if coalesce(v_total, 0) < v_amount_paid then
    raise exception 'The confirmed order total cannot be less than the amount already paid.';
  end if;

  update public.admin_orders
  set total_amount = coalesce(v_total, 0),
      book_title = v_first_title,
      book_id = v_first_book_id,
      unit_price = v_first_unit_price,
      discount_percent = coalesce(v_order_discount, 0),
      pricing_status = 'confirmed'
  where id = p_order_id;
  return true;
end;
$$;

create or replace function public.apply_customer_order_discount(
  p_order_id uuid,
  p_discount_percent numeric
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.admin_orders%rowtype;
  v_total numeric(10, 2);
begin
  select * into v_order
  from public.admin_orders
  where id = p_order_id
  for update;
  if not found then raise exception 'Order was not found.'; end if;
  if v_order.pricing_status <> 'confirmed' then
    raise exception 'Confirm all book prices before applying a discount.';
  end if;
  if v_order.supply_status <> 'yet_to_supply' then
    raise exception 'A discount can only be applied before the order is supplied or cancelled.';
  end if;
  if p_discount_percent not in (0, 10, 15, 20, 25) then
    raise exception 'Choose a discount of 0, 10, 15, 20, or 25 percent.';
  end if;
  if exists (
    select 1 from public.admin_order_payments
    where order_id = p_order_id and status = 'pending'
  ) then
    raise exception 'Review pending payments before applying a discount.';
  end if;

  update public.admin_order_items
  set discount_percent = p_discount_percent,
      line_total = round(quantity * unit_price * (1 - p_discount_percent / 100), 2)
  where order_id = p_order_id;

  select sum(line_total) into v_total
  from public.admin_order_items
  where order_id = p_order_id;
  if v_total is null then raise exception 'The order has no book lines.'; end if;
  if v_total < v_order.amount_paid then
    raise exception 'The discounted total cannot be less than the amount already paid.';
  end if;

  update public.admin_orders
  set total_amount = v_total,
      discount_percent = p_discount_percent
  where id = p_order_id;
  return true;
end;
$$;

revoke all on function public.apply_customer_order_discount(uuid, numeric) from public, anon, authenticated;
grant execute on function public.apply_customer_order_discount(uuid, numeric) to service_role;

notify pgrst, 'reload schema';
