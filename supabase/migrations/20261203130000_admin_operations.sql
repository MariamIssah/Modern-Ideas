create table if not exists public.admin_orders (
  id uuid primary key default gen_random_uuid(),
  customer_name text not null check (char_length(trim(customer_name)) between 1 and 180),
  school text not null default '',
  phone text not null default '',
  location text not null default '',
  book_title text not null check (char_length(trim(book_title)) between 1 and 180),
  book_id text,
  quantity integer not null default 1 check (quantity > 0),
  unit_price numeric(10,2) not null check (unit_price >= 0),
  discount_percent numeric(5,2) not null default 0 check (discount_percent >= 0 and discount_percent <= 100),
  total_amount numeric(10,2) not null check (total_amount >= 0),
  amount_paid numeric(10,2) not null default 0 check (amount_paid >= 0),
  supply_status text not null default 'yet_to_supply' check (supply_status in ('yet_to_supply','supplied','cancelled')),
  notes text not null default '',
  created_at timestamptz not null default now(),
  supplied_at timestamptz
);

create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  book_id text,
  book_title text not null check (char_length(trim(book_title)) between 1 and 180),
  movement_type text not null check (movement_type in ('incoming','supplied','adjustment')),
  quantity integer not null check (quantity > 0),
  notes text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.admin_expenses (
  id uuid primary key default gen_random_uuid(),
  description text not null check (char_length(trim(description)) between 1 and 240),
  category text not null default 'General',
  amount numeric(10,2) not null check (amount >= 0),
  amount_paid numeric(10,2) not null default 0 check (amount_paid >= 0),
  due_date date,
  status text not null default 'unpaid' check (status in ('paid','part_paid','unpaid')),
  notes text not null default '',
  created_at timestamptz not null default now()
);

alter table public.admin_orders enable row level security;
alter table public.stock_movements enable row level security;
alter table public.admin_expenses enable row level security;

revoke all on public.admin_orders from anon, authenticated;
revoke all on public.stock_movements from anon, authenticated;
revoke all on public.admin_expenses from anon, authenticated;
grant all on public.admin_orders to service_role;
grant all on public.stock_movements to service_role;
grant all on public.admin_expenses to service_role;
