create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  email text unique,
  name text not null check (char_length(trim(name)) between 1 and 180),
  phone text not null default '',
  school text not null default '',
  location text not null default '',
  legacy_identity text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.admin_orders
  add column if not exists customer_id uuid references public.customers(id) on delete set null,
  add column if not exists customer_email text not null default '',
  add column if not exists receipt_confirmation_token_hash text,
  add column if not exists receipt_confirmation_sent_at timestamptz,
  add column if not exists customer_confirmed_at timestamptz;

create table if not exists public.admin_order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.admin_orders(id) on delete cascade,
  book_id text,
  book_title text not null check (char_length(trim(book_title)) between 1 and 180),
  quantity integer not null check (quantity > 0),
  unit_price numeric(10, 2) not null check (unit_price >= 0),
  discount_percent numeric(5, 2) not null default 0 check (discount_percent >= 0 and discount_percent <= 100),
  line_total numeric(10, 2) not null check (line_total >= 0),
  created_at timestamptz not null default now()
);

create index if not exists admin_orders_customer_id_idx
  on public.admin_orders(customer_id);
create index if not exists admin_order_items_order_id_idx
  on public.admin_order_items(order_id);

with legacy_orders as (
  select
    o.*,
    lower(trim(o.customer_name)) || '|' ||
      case
        when regexp_replace(coalesce(o.phone, ''), '[^0-9]', '', 'g') <> ''
          then regexp_replace(coalesce(o.phone, ''), '[^0-9]', '', 'g')
        else 'order:' || o.id::text
      end as migration_identity
  from public.admin_orders o
  where o.customer_id is null
),
legacy_customers as (
  select distinct on (migration_identity)
    migration_identity,
    customer_name,
    phone,
    school,
    location,
    created_at
  from legacy_orders
  order by migration_identity, created_at
)
insert into public.customers (legacy_identity, name, phone, school, location)
select migration_identity, customer_name, coalesce(phone, ''), coalesce(school, ''), coalesce(location, '')
from legacy_customers
on conflict (legacy_identity) do nothing;

update public.admin_orders o
set customer_id = c.id
from public.customers c
where o.customer_id is null
  and c.legacy_identity = lower(trim(o.customer_name)) || '|' ||
    case
      when regexp_replace(coalesce(o.phone, ''), '[^0-9]', '', 'g') <> ''
        then regexp_replace(coalesce(o.phone, ''), '[^0-9]', '', 'g')
      else 'order:' || o.id::text
    end;

insert into public.admin_order_items (
  order_id, book_id, book_title, quantity, unit_price, discount_percent, line_total
)
select
  o.id,
  o.book_id,
  o.book_title,
  o.quantity,
  o.unit_price,
  o.discount_percent,
  o.total_amount
from public.admin_orders o
where not exists (
  select 1
  from public.admin_order_items i
  where i.order_id = o.id
);

alter table public.customers enable row level security;
alter table public.admin_order_items enable row level security;

revoke all on public.customers from anon, authenticated;
revoke all on public.admin_order_items from anon, authenticated;
grant all on public.customers to service_role;
grant all on public.admin_order_items to service_role;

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
  v_legacy_identity text;
begin
  if nullif(trim(p_name), '') is null or nullif(trim(p_email), '') is null then
    raise exception 'Customer name and email are required.';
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
      or v_quantity is null or v_unit_price is null
      or v_quantity < 1 or v_quantity > 1000
      or v_unit_price < 0 or v_discount < 0 or v_discount > 100 then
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

  v_legacy_identity := lower(trim(p_name)) || '|' ||
    regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');

  select c.id into v_customer_id
  from public.customers c
  where c.email = lower(trim(p_email))
  limit 1;

  if v_customer_id is not null then
    update public.customers
    set updated_at = now()
    where id = v_customer_id;
  else
    select c.id into v_customer_id
    from public.customers c
    where c.email is null
      and c.legacy_identity = v_legacy_identity
    limit 1;

    if v_customer_id is not null then
      update public.customers
      set email = lower(trim(p_email)),
          name = trim(p_name),
          phone = coalesce(trim(p_phone), ''),
          school = coalesce(trim(p_school), ''),
          location = coalesce(trim(p_location), ''),
          legacy_identity = null,
          updated_at = now()
      where id = v_customer_id;
    else
      insert into public.customers (email, name, phone, school, location)
      values (lower(trim(p_email)), trim(p_name), coalesce(trim(p_phone), ''), coalesce(trim(p_school), ''), coalesce(trim(p_location), ''))
      on conflict (email) do update
        set updated_at = now()
      returning id into v_customer_id;
    end if;
  end if;

  insert into public.admin_orders (
    customer_id, customer_email, customer_name, school, phone, location,
    book_title, book_id, quantity, unit_price, discount_percent, total_amount,
    amount_paid, supply_status, notes
  )
  values (
    v_customer_id, lower(trim(p_email)), trim(p_name), coalesce(trim(p_school), ''),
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

notify pgrst, 'reload schema';
