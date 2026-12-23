alter table public.customers
  add column if not exists external_customer_id text,
  add column if not exists account_status text not null default 'unregistered',
  add column if not exists account_activated_at timestamptz,
  add column if not exists import_batch_id uuid,
  add column if not exists registration_status text not null default 'historical';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'customers_account_status_check'
      and conrelid = 'public.customers'::regclass
  ) then
    alter table public.customers
      add constraint customers_account_status_check
      check (account_status in ('unregistered', 'invited', 'activated'));
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'customers_registration_status_check'
      and conrelid = 'public.customers'::regclass
  ) then
    alter table public.customers
      add constraint customers_registration_status_check
      check (registration_status in ('historical', 'registered', 'walk_in', 'guest'));
  end if;
end
$$;

create unique index if not exists customers_external_customer_id_uidx
  on public.customers(external_customer_id)
  where external_customer_id is not null;

create table if not exists public.customer_import_batches (
  id uuid primary key default gen_random_uuid(),
  file_name text not null,
  imported_by text not null default 'admin',
  status text not null default 'review'
    check (status in ('review', 'partial', 'imported', 'cancelled')),
  total_rows integer not null default 0 check (total_rows >= 0),
  imported_rows integer not null default 0 check (imported_rows >= 0),
  duplicate_rows integer not null default 0 check (duplicate_rows >= 0),
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create table if not exists public.customer_import_rows (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.customer_import_batches(id) on delete cascade,
  row_number integer not null check (row_number >= 1),
  external_customer_id text,
  name text not null,
  email text,
  phone text not null default '',
  contact_person text not null default '',
  customer_type text not null default 'individual'
    check (customer_type in ('school', 'agent', 'individual')),
  school text not null default '',
  location text not null default '',
  debts_json jsonb not null default '[]'::jsonb,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'skipped', 'duplicate', 'imported', 'error')),
  match_customer_id uuid references public.customers(id) on delete set null,
  match_reason text not null default '',
  error text not null default '',
  normalized_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists customer_import_rows_batch_status_idx
  on public.customer_import_rows(batch_id, status);

create table if not exists public.customer_debts (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete restrict,
  origin_year integer not null check (origin_year between 2020 and 2100),
  invoice_number text not null default '',
  source text not null default 'Historical import',
  original_amount numeric(12, 2) not null check (original_amount >= 0),
  remaining_balance numeric(12, 2) not null check (remaining_balance >= 0),
  status text not null default 'unpaid'
    check (status in ('unpaid', 'part_paid', 'paid', 'written_off')),
  debt_date date,
  notes text not null default '',
  import_batch_id uuid references public.customer_import_batches(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists customer_debts_customer_year_idx
  on public.customer_debts(customer_id, origin_year);
create index if not exists customer_debts_invoice_idx
  on public.customer_debts(invoice_number);
create index if not exists customer_debts_status_idx
  on public.customer_debts(status, remaining_balance);

create table if not exists public.customer_repayments (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete restrict,
  amount numeric(12, 2) not null check (amount > 0),
  payment_method text not null
    check (payment_method in ('cash', 'momo', 'bank_transfer', 'credit_adjustment')),
  reference text not null default '',
  notes text not null default '',
  received_by text not null default 'admin',
  recorded_by text,
  received_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table if not exists public.customer_repayment_allocations (
  id uuid primary key default gen_random_uuid(),
  repayment_id uuid not null references public.customer_repayments(id) on delete restrict,
  debt_id uuid not null references public.customer_debts(id) on delete restrict,
  amount numeric(12, 2) not null check (amount > 0),
  created_at timestamptz not null default now(),
  unique (repayment_id, debt_id)
);

create table if not exists public.order_credit_decisions (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.admin_orders(id) on delete cascade,
  customer_id uuid references public.customers(id) on delete set null,
  previous_outstanding numeric(12, 2) not null check (previous_outstanding >= 0),
  new_order_amount numeric(12, 2) not null check (new_order_amount >= 0),
  potential_exposure numeric(12, 2) not null check (potential_exposure >= 0),
  decision text not null
    check (decision in ('approved', 'held', 'request_payment', 'special_credit')),
  reason text not null default '',
  ai_summary text not null default '',
  decided_by text,
  decided_at timestamptz not null default now()
);

create table if not exists public.financial_audit_log (
  id uuid primary key default gen_random_uuid(),
  entity_type text not null,
  entity_id text,
  action text not null,
  old_value jsonb,
  new_value jsonb,
  reason text not null default '',
  actor text,
  created_at timestamptz not null default now()
);

create table if not exists public.stock_reconciliations (
  id uuid primary key default gen_random_uuid(),
  book_id text not null,
  book_title text not null,
  opening_stock integer not null default 0,
  stock_received integer not null default 0,
  recorded_sales integer not null default 0,
  recorded_returns integer not null default 0,
  actual_physical_stock integer not null check (actual_physical_stock >= 0),
  expected_stock integer not null,
  variance integer not null,
  status text not null default 'open'
    check (status in ('open', 'investigating', 'resolved')),
  cause text,
  notes text not null default '',
  reconciled_by text,
  reconciled_at timestamptz not null default now()
);

create index if not exists stock_reconciliations_status_idx
  on public.stock_reconciliations(status, reconciled_at desc);

alter table public.admin_orders
  add column if not exists credit_hold_status text not null default 'none'
    check (credit_hold_status in ('none', 'held', 'approved_special', 'payment_requested'));

create or replace function public.apply_customer_repayment()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_allocated numeric(12, 2);
  v_repayment_total numeric(12, 2);
begin
  select coalesce(sum(amount), 0)
  into v_allocated
  from public.customer_repayment_allocations
  where repayment_id = new.repayment_id;

  select amount
  into v_repayment_total
  from public.customer_repayments
  where id = new.repayment_id;

  if v_repayment_total is null then
    raise exception 'The repayment record was not found.';
  end if;

  if v_allocated + new.amount > v_repayment_total then
    raise exception 'Repayment allocation exceeds the repayment amount.';
  end if;

  if exists (
    select 1
    from public.customer_repayments r
    join public.customer_debts d on d.id = new.debt_id
    where r.id = new.repayment_id
      and d.customer_id is distinct from r.customer_id
  ) then
    raise exception 'Repayment and debt must belong to the same customer.';
  end if;

  if exists (
    select 1
    from public.customer_debts
    where id = new.debt_id
      and remaining_balance < new.amount
  ) then
    raise exception 'Repayment allocation exceeds the debt balance.';
  end if;

  update public.customer_debts d
  set remaining_balance = greatest(d.remaining_balance - new.amount, 0),
      status = case
        when d.remaining_balance - new.amount <= 0 then 'paid'
        when d.remaining_balance > new.amount then 'part_paid'
        else 'part_paid'
      end,
      updated_at = now()
  where d.id = new.debt_id;

  if not found then
    raise exception 'The debt record was not found.';
  end if;

  return new;
end;
$$;

drop trigger if exists customer_repayment_allocation_update on public.customer_repayment_allocations;
create trigger customer_repayment_allocation_update
after insert on public.customer_repayment_allocations
for each row execute function public.apply_customer_repayment();

create or replace function public.customer_outstanding_balance(p_customer_id uuid)
returns numeric
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(sum(remaining_balance), 0)
  from public.customer_debts
  where customer_id = p_customer_id
    and status in ('unpaid', 'part_paid');
$$;

revoke all on public.customer_import_batches from anon, authenticated;
revoke all on public.customer_import_rows from anon, authenticated;
revoke all on public.customer_debts from anon, authenticated;
revoke all on public.customer_repayments from anon, authenticated;
revoke all on public.customer_repayment_allocations from anon, authenticated;
revoke all on public.order_credit_decisions from anon, authenticated;
revoke all on public.financial_audit_log from anon, authenticated;
revoke all on public.stock_reconciliations from anon, authenticated;
grant all on public.customer_import_batches to service_role;
grant all on public.customer_import_rows to service_role;
grant all on public.customer_debts to service_role;
grant all on public.customer_repayments to service_role;
grant all on public.customer_repayment_allocations to service_role;
grant all on public.order_credit_decisions to service_role;
grant all on public.financial_audit_log to service_role;
grant all on public.stock_reconciliations to service_role;

revoke all on function public.customer_outstanding_balance(uuid) from public, anon, authenticated;
grant execute on function public.customer_outstanding_balance(uuid) to service_role;

notify pgrst, 'reload schema';

