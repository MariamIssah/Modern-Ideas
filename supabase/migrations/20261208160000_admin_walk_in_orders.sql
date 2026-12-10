create or replace function public.create_customer_order(
  p_name text,
  p_email text,
  p_phone text,
  p_school text,
  p_location text,
  p_notes text,
  p_items jsonb,
  p_amount_paid numeric
)
returns table (order_id uuid, customer_id uuid, total_amount numeric)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_customer_id uuid;
  v_order_id uuid;
  v_total numeric(10, 2) := 0;
  v_total_quantity integer := 0;
  v_first_title text;
  v_first_book_id text;
  v_first_unit_price numeric(10, 2);
  v_item jsonb;
  v_book_id text;
  v_book_title text;
  v_quantity integer;
  v_unit_price numeric(10, 2);
  v_discount numeric(5, 2);
  v_line_total numeric(10, 2);
  v_email text := nullif(lower(trim(coalesce(p_email, ''))), '');
  v_legacy_identity text;
  v_normalized_phone text;
begin
  if nullif(trim(p_name), '') is null then
    raise exception 'Customer name is required.';
  end if;
  if v_email is not null and v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'Customer email address is invalid.';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'An order must contain between 1 and 25 book lines.';
  end if;
  if jsonb_array_length(p_items) not between 1 and 25 then
    raise exception 'An order must contain between 1 and 25 book lines.';
  end if;

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_book_id := nullif(trim(v_item->>'book_id'), '');
    v_book_title := trim(coalesce(v_item->>'book_title', ''));
    v_quantity := (v_item->>'quantity')::integer;
    v_unit_price := (v_item->>'unit_price')::numeric;
    v_discount := coalesce((v_item->>'discount_percent')::numeric, 0);

    if v_book_title = '' or char_length(v_book_title) > 180
      or v_quantity is null or v_quantity not between 1 and 1000
      or v_unit_price is null or v_unit_price < 0
      or v_discount not between 0 and 100 then
      raise exception 'An order line contains invalid book details.';
    end if;

    v_line_total := round(v_quantity * v_unit_price * (1 - v_discount / 100), 2);
    v_total := v_total + v_line_total;
    v_total_quantity := v_total_quantity + v_quantity;
    if v_first_title is null then
      v_first_title := v_book_title;
      v_first_book_id := v_book_id;
      v_first_unit_price := v_unit_price;
    end if;
  end loop;

  v_normalized_phone := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  v_legacy_identity := lower(trim(p_name)) || '|' ||
    case
      when v_normalized_phone <> '' then v_normalized_phone
      else 'order:' || gen_random_uuid()::text
    end;

  if v_email is not null then
    select c.id into v_customer_id
    from public.customers c
    where c.email = v_email
    limit 1;
  end if;

  if v_customer_id is null then
    select c.id into v_customer_id
    from public.customers c
    where c.email is null
      and c.legacy_identity = v_legacy_identity
    limit 1;
  end if;

  if v_customer_id is not null then
    update public.customers
    set email = v_email,
        name = trim(p_name),
        phone = coalesce(trim(p_phone), ''),
        school = coalesce(trim(p_school), ''),
        location = coalesce(trim(p_location), ''),
        legacy_identity = case when v_email is null then v_legacy_identity else null end,
        updated_at = now()
    where id = v_customer_id;
  else
    insert into public.customers (email, name, phone, school, location, legacy_identity)
    values (
      v_email,
      trim(p_name),
      coalesce(trim(p_phone), ''),
      coalesce(trim(p_school), ''),
      coalesce(trim(p_location), ''),
      case when v_email is null then v_legacy_identity else null end
    )
    on conflict (email) do update
      set updated_at = now()
    returning id into v_customer_id;
  end if;

  insert into public.admin_orders (
    customer_id, customer_email, customer_name, school, phone, location,
    book_title, book_id, quantity, unit_price, discount_percent, total_amount,
    amount_paid, supply_status, notes
  )
  values (
    v_customer_id, coalesce(v_email, ''), trim(p_name), coalesce(trim(p_school), ''),
    coalesce(trim(p_phone), ''), coalesce(trim(p_location), ''),
    v_first_title, v_first_book_id, v_total_quantity, v_first_unit_price, 0,
    v_total, least(greatest(coalesce(p_amount_paid, 0), 0), v_total),
    'yet_to_supply', coalesce(trim(p_notes), '')
  )
  returning id into v_order_id;

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_book_id := nullif(trim(v_item->>'book_id'), '');
    v_book_title := trim(v_item->>'book_title');
    v_quantity := (v_item->>'quantity')::integer;
    v_unit_price := (v_item->>'unit_price')::numeric;
    v_discount := coalesce((v_item->>'discount_percent')::numeric, 0);
    v_line_total := round(v_quantity * v_unit_price * (1 - v_discount / 100), 2);

    insert into public.admin_order_items (
      order_id, book_id, book_title, quantity, unit_price, discount_percent, line_total
    )
    values (
      v_order_id, v_book_id, v_book_title, v_quantity, v_unit_price, v_discount, v_line_total
    );
  end loop;

  return query select v_order_id, v_customer_id, v_total;
end;
$$;

revoke all on function public.create_customer_order(text, text, text, text, text, text, jsonb, numeric) from public, anon, authenticated;
grant execute on function public.create_customer_order(text, text, text, text, text, text, jsonb, numeric) to service_role;

create or replace function public.create_customer_order_for_existing_customer(
  p_customer_id uuid,
  p_name text,
  p_email text,
  p_phone text,
  p_school text,
  p_location text,
  p_notes text,
  p_items jsonb,
  p_amount_paid numeric,
  p_order_source text,
  p_pricing_status text,
  p_payment_method text
)
returns table (order_id uuid, customer_id uuid, total_amount numeric)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_created record;
begin
  if not exists (select 1 from public.customers where id = p_customer_id) then
    raise exception 'Customer was not found.';
  end if;

  select * into v_created
  from public.create_customer_order_v2(
    p_name,
    p_email,
    p_phone,
    p_school,
    p_location,
    p_notes,
    p_items,
    p_amount_paid,
    p_order_source,
    p_pricing_status,
    p_payment_method
  );

  update public.admin_orders
  set customer_id = p_customer_id
  where id = v_created.order_id;
  if not found then
    raise exception 'The order was created but could not be linked to the selected customer.';
  end if;
  update public.admin_order_payments
  set customer_id = p_customer_id
  where order_id = v_created.order_id;

  if v_created.customer_id <> p_customer_id then
    delete from public.customers c
    where c.id = v_created.customer_id
      and not exists (
        select 1 from public.admin_orders o where o.customer_id = c.id
      );
  end if;

  return query select v_created.order_id, p_customer_id, v_created.total_amount;
end;
$$;

revoke all on function public.create_customer_order_for_existing_customer(uuid, text, text, text, text, text, text, jsonb, numeric, text, text, text) from public, anon, authenticated;
grant execute on function public.create_customer_order_for_existing_customer(uuid, text, text, text, text, text, text, jsonb, numeric, text, text, text) to service_role;

notify pgrst, 'reload schema';
