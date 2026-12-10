create table if not exists public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 180),
  email text not null check (char_length(trim(email)) between 3 and 254),
  phone text not null default '' check (char_length(phone) <= 40),
  subject text not null check (char_length(trim(subject)) between 1 and 180),
  message text not null check (char_length(trim(message)) between 10 and 4000),
  status text not null default 'new' check (status in ('new', 'in_progress', 'resolved')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists support_tickets_created_at_idx
  on public.support_tickets(created_at desc);
create index if not exists support_tickets_status_created_at_idx
  on public.support_tickets(status, created_at desc);

alter table public.support_tickets enable row level security;
revoke all on public.support_tickets from anon, authenticated;
grant all on public.support_tickets to service_role;
