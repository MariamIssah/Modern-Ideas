alter table public.admin_orders
  add column if not exists order_source text not null default 'legacy'
    check (order_source in ('customer', 'admin', 'legacy')),
  add column if not exists pricing_status text not null default 'confirmed'
    check (pricing_status in ('pending', 'confirmed'));

update public.admin_orders
set pricing_status = 'pending'
where total_amount = 0 and pricing_status = 'confirmed';

create table if not exists public.customer_access_tokens (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists customer_access_tokens_customer_created_idx
  on public.customer_access_tokens(customer_id, created_at desc);

create table if not exists public.admin_order_payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.admin_orders(id) on delete cascade,
  customer_id uuid references public.customers(id) on delete set null,
  amount numeric(10, 2) not null check (amount > 0),
  payment_method text not null check (payment_method in ('momo', 'bank', 'cash', 'legacy')),
  reference text not null default '',
  notes text not null default '',
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'rejected')),
  submitted_by text not null check (submitted_by in ('customer', 'admin')),
  confirmed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists admin_order_payments_order_created_idx
  on public.admin_order_payments(order_id, created_at desc);

insert into public.admin_order_payments (
  order_id, customer_id, amount, payment_method, reference, status, submitted_by, confirmed_at
)
select
  o.id, o.customer_id, o.amount_paid, 'legacy', 'Recorded before payment history was enabled',
  'confirmed', 'admin', o.created_at
from public.admin_orders o
where o.amount_paid > 0
  and not exists (
    select 1 from public.admin_order_payments p
    where p.order_id = o.id and p.payment_method = 'legacy'
  );

create or replace function public.recalculate_order_paid_amount()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_order_id uuid := coalesce(new.order_id, old.order_id);
begin
  update public.admin_orders o
  set amount_paid = coalesce((
    select sum(p.amount)
    from public.admin_order_payments p
    where p.order_id = v_order_id and p.status = 'confirmed'
  ), 0)
  where o.id = v_order_id;
  return coalesce(new, old);
end;
$$;

drop trigger if exists admin_order_payments_recalculate_paid on public.admin_order_payments;
create trigger admin_order_payments_recalculate_paid
after insert or update or delete on public.admin_order_payments
for each row execute function public.recalculate_order_paid_amount();

create table if not exists public.admin_order_returns (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.admin_orders(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  reason text not null check (char_length(trim(reason)) between 1 and 2000),
  status text not null default 'requested' check (status in ('requested', 'received', 'rejected')),
  credit_amount numeric(10, 2) not null default 0 check (credit_amount >= 0),
  created_at timestamptz not null default now(),
  received_at timestamptz
);

create table if not exists public.admin_order_return_items (
  id uuid primary key default gen_random_uuid(),
  return_id uuid not null references public.admin_order_returns(id) on delete cascade,
  order_item_id uuid not null references public.admin_order_items(id) on delete restrict,
  book_title text not null,
  quantity integer not null check (quantity > 0),
  unit_price numeric(10, 2) not null check (unit_price >= 0),
  discount_percent numeric(5, 2) not null default 0 check (discount_percent between 0 and 100),
  line_total numeric(10, 2) not null check (line_total >= 0)
);

create index if not exists admin_order_returns_order_created_idx
  on public.admin_order_returns(order_id, created_at desc);
create index if not exists admin_order_return_items_return_idx
  on public.admin_order_return_items(return_id);

alter table public.customer_access_tokens enable row level security;
alter table public.admin_order_payments enable row level security;
alter table public.admin_order_returns enable row level security;
alter table public.admin_order_return_items enable row level security;

revoke all on public.customer_access_tokens from anon, authenticated;
revoke all on public.admin_order_payments from anon, authenticated;
revoke all on public.admin_order_returns from anon, authenticated;
revoke all on public.admin_order_return_items from anon, authenticated;
grant all on public.customer_access_tokens to service_role;
grant all on public.admin_order_payments to service_role;
grant all on public.admin_order_returns to service_role;
grant all on public.admin_order_return_items to service_role;

create or replace function public.create_customer_order_v2(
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
  v_order_id uuid;
  v_customer_id uuid;
  v_total_amount numeric;
begin
  if p_order_source not in ('customer', 'admin') then
    raise exception 'Order source is invalid.';
  end if;
  if p_pricing_status not in ('pending', 'confirmed') then
    raise exception 'Pricing status is invalid.';
  end if;

  select created.order_id, created.customer_id, created.total_amount
  into v_order_id, v_customer_id, v_total_amount
  from public.create_customer_order(
    p_name, p_email, p_phone, p_school, p_location, p_notes, p_items, p_amount_paid
  ) as created;

  update public.admin_orders
  set order_source = p_order_source,
      pricing_status = p_pricing_status
  where id = v_order_id;

  if coalesce(p_amount_paid, 0) > 0 then
    insert into public.admin_order_payments (
      order_id, customer_id, amount, payment_method, status, submitted_by, confirmed_at
    )
    values (
      v_order_id, v_customer_id, p_amount_paid,
      case when p_payment_method in ('momo', 'bank', 'cash') then p_payment_method else 'legacy' end,
      'confirmed', 'admin', now()
    );
  end if;

  return query select v_order_id, v_customer_id, v_total_amount;
end;
$$;

create or replace function public.replace_customer_order_items(
  p_order_id uuid,
  p_customer_id uuid,
  p_items jsonb,
  p_notes text,
  p_price_pending boolean
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.admin_orders%rowtype;
  v_item jsonb;
  v_count integer := 0;
  v_quantity integer;
  v_unit_price numeric(10, 2);
  v_discount numeric(5, 2);
  v_line_total numeric(10, 2);
  v_total numeric(10, 2) := 0;
  v_total_quantity integer := 0;
  v_first_title text;
  v_first_book_id text;
  v_first_unit_price numeric(10, 2);
begin
  select * into v_order
  from public.admin_orders
  where id = p_order_id and customer_id = p_customer_id
  for update;
  if not found then raise exception 'Order was not found.'; end if;
  if v_order.supply_status <> 'yet_to_supply' then
    raise exception 'This order can no longer be changed. Contact us to request a return.';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'Choose between 1 and 25 book lines.';
  end if;
  if jsonb_array_length(p_items) not between 1 and 25 then
    raise exception 'Choose between 1 and 25 book lines.';
  end if;

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_count := v_count + 1;
    v_quantity := (v_item->>'quantity')::integer;
    v_unit_price := (v_item->>'unit_price')::numeric;
    v_discount := coalesce((v_item->>'discount_percent')::numeric, 0);
    if nullif(trim(v_item->>'book_title'), '') is null
      or v_quantity is null or v_quantity not between 1 and 1000
      or v_unit_price is null or v_unit_price < 0
      or v_discount not between 0 and 100 then
      raise exception 'An order line contains invalid book details.';
    end if;
    v_line_total := round(v_quantity * v_unit_price * (1 - v_discount / 100), 2);
    v_total := v_total + v_line_total;
    v_total_quantity := v_total_quantity + v_quantity;
    if v_first_title is null then
      v_first_title := trim(v_item->>'book_title');
      v_first_book_id := nullif(trim(v_item->>'book_id'), '');
      v_first_unit_price := v_unit_price;
    end if;
  end loop;

  if v_count < 1 then raise exception 'Choose at least one book.'; end if;
  if v_total < v_order.amount_paid then
    raise exception 'The revised order total cannot be less than the amount already paid.';
  end if;
  if exists (
    select 1 from public.admin_order_payments p
    where p.order_id = p_order_id and p.status = 'pending'
  ) then
    raise exception 'Wait for pending payments to be reviewed before changing the order.';
  end if;
  delete from public.admin_order_items where order_id = p_order_id;
  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_quantity := (v_item->>'quantity')::integer;
    v_unit_price := (v_item->>'unit_price')::numeric;
    v_discount := coalesce((v_item->>'discount_percent')::numeric, 0);
    v_line_total := round(v_quantity * v_unit_price * (1 - v_discount / 100), 2);
    insert into public.admin_order_items (
      order_id, book_id, book_title, quantity, unit_price, discount_percent, line_total
    )
    values (
      p_order_id, nullif(trim(v_item->>'book_id'), ''), trim(v_item->>'book_title'),
      v_quantity, v_unit_price, v_discount, v_line_total
    );
  end loop;

  update public.admin_orders
  set book_title = v_first_title,
      book_id = v_first_book_id,
      quantity = v_total_quantity,
      unit_price = v_first_unit_price,
      total_amount = v_total,
      pricing_status = case when p_price_pending then 'pending' else 'confirmed' end,
      notes = coalesce(trim(p_notes), '')
  where id = p_order_id;
  return true;
end;
$$;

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
    if v_unit_price is null or v_unit_price < 0 then
      raise exception 'Each book needs a valid price.';
    end if;
    update public.admin_order_items i
    set unit_price = v_unit_price,
        line_total = round(i.quantity * v_unit_price * (1 - i.discount_percent / 100), 2)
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
      pricing_status = 'confirmed'
  where id = p_order_id;
  return true;
end;
$$;

create or replace function public.create_customer_return(
  p_order_id uuid,
  p_customer_id uuid,
  p_reason text,
  p_items jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.admin_orders%rowtype;
  v_return_id uuid;
  v_item jsonb;
  v_order_item_id uuid;
  v_quantity integer;
  v_sold_quantity integer;
  v_previously_requested integer;
  v_title text;
  v_unit_price numeric(10, 2);
  v_discount numeric(5, 2);
  v_line_total numeric(10, 2);
  v_total numeric(10, 2) := 0;
begin
  select * into v_order
  from public.admin_orders
  where id = p_order_id and customer_id = p_customer_id
  for update;
  if not found then raise exception 'Order was not found.'; end if;
  if v_order.supply_status <> 'supplied' or v_order.customer_confirmed_at is null then
    raise exception 'Confirm that the books were received before requesting a return.';
  end if;
  if nullif(trim(p_reason), '') is null or char_length(trim(p_reason)) > 2000 then
    raise exception 'A return reason is required.';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'Select at least one book to return.';
  end if;
  if jsonb_array_length(p_items) not between 1 and 25 then
    raise exception 'Select at least one book to return.';
  end if;

  insert into public.admin_order_returns (order_id, customer_id, reason)
  values (p_order_id, p_customer_id, trim(p_reason))
  returning id into v_return_id;

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_order_item_id := (v_item->>'orderItemId')::uuid;
    v_quantity := (v_item->>'quantity')::integer;
    if v_quantity is null or v_quantity < 1 then
      raise exception 'Return quantities must be positive whole numbers.';
    end if;

    select i.quantity, i.book_title, i.unit_price, i.discount_percent
    into v_sold_quantity, v_title, v_unit_price, v_discount
    from public.admin_order_items i
    where i.id = v_order_item_id and i.order_id = p_order_id;
    if not found then raise exception 'A selected book does not belong to this order.'; end if;

    select coalesce(sum(ri.quantity), 0)
    into v_previously_requested
    from public.admin_order_return_items ri
    join public.admin_order_returns r on r.id = ri.return_id
    where ri.order_item_id = v_order_item_id and r.status <> 'rejected';
    if v_quantity + v_previously_requested > v_sold_quantity then
      raise exception 'Return quantity exceeds the number of books available to return.';
    end if;

    v_line_total := round(v_quantity * v_unit_price * (1 - v_discount / 100), 2);
    v_total := v_total + v_line_total;
    insert into public.admin_order_return_items (
      return_id, order_item_id, book_title, quantity, unit_price, discount_percent, line_total
    )
    values (
      v_return_id, v_order_item_id, v_title, v_quantity, v_unit_price, v_discount, v_line_total
    );
  end loop;

  update public.admin_order_returns set credit_amount = v_total where id = v_return_id;
  return v_return_id;
end;
$$;

revoke all on function public.create_customer_order(text, text, text, text, text, text, jsonb, numeric) from public, anon, authenticated;
revoke all on function public.create_customer_order_v2(text, text, text, text, text, text, jsonb, numeric, text, text, text) from public, anon, authenticated;
revoke all on function public.replace_customer_order_items(uuid, uuid, jsonb, text, boolean) from public, anon, authenticated;
revoke all on function public.finalize_customer_order_pricing(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.create_customer_return(uuid, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.create_customer_order_v2(text, text, text, text, text, text, jsonb, numeric, text, text, text) to service_role;
grant execute on function public.replace_customer_order_items(uuid, uuid, jsonb, text, boolean) to service_role;
grant execute on function public.finalize_customer_order_pricing(uuid, jsonb) to service_role;
grant execute on function public.create_customer_return(uuid, uuid, text, jsonb) to service_role;

notify pgrst, 'reload schema';
notify pgrst, 'reload schema';
