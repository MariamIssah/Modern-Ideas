create table if not exists public.catalog_book_overrides (
  book_id text primary key check (char_length(trim(book_id)) between 1 and 80),
  title text not null check (char_length(trim(title)) between 1 and 180),
  series text not null check (char_length(trim(series)) between 1 and 120),
  level text not null check (char_length(trim(level)) between 1 and 80),
  subject text not null check (char_length(trim(subject)) between 1 and 120),
  price numeric(10, 2) check (price is null or price >= 0),
  image text,
  updated_at timestamptz not null default now()
);

alter table public.catalog_book_overrides enable row level security;
revoke all on public.catalog_book_overrides from anon, authenticated;
grant all on public.catalog_book_overrides to service_role;

alter table public.catalog_books
  alter column image drop not null;
