create table if not exists public.catalog_price_overrides (
  book_id text primary key,
  price numeric(10, 2) check (price is null or price >= 0),
  updated_at timestamptz not null default now()
);

alter table public.catalog_price_overrides enable row level security;
revoke all on public.catalog_price_overrides from anon, authenticated;
grant all on public.catalog_price_overrides to service_role;
