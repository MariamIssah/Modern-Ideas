create table if not exists public.catalog_publications (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(trim(name)) between 1 and 120),
  created_at timestamptz not null default now()
);

insert into public.catalog_publications (name)
values
  ('Adwempa Ara Nko Publication'),
  ('AHYESE MFANTSE'),
  ('Bio Series'),
  ('Don Series'),
  ('EBS Series'),
  ('Excellence Series'),
  ('Flamingo'),
  ('Golden Series'),
  ('Prof and Figures Series'),
  ('Victory Series')
on conflict (name) do nothing;

create table if not exists public.catalog_books (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(trim(title)) between 1 and 180),
  series text not null references public.catalog_publications(name) on update cascade on delete restrict,
  level text not null check (char_length(trim(level)) between 1 and 80),
  subject text not null check (char_length(trim(subject)) between 1 and 120),
  price numeric(10, 2) check (price is null or price >= 0),
  image text not null,
  created_at timestamptz not null default now()
);

alter table public.catalog_publications enable row level security;
alter table public.catalog_books enable row level security;

revoke all on public.catalog_publications from anon, authenticated;
revoke all on public.catalog_books from anon, authenticated;
grant all on public.catalog_publications to service_role;
grant all on public.catalog_books to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('book-covers', 'book-covers', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;
