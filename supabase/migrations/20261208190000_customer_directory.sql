alter table public.customers
  add column if not exists customer_type text not null default 'individual';

update public.customers c
set customer_type = 'agent'
where exists (
  select 1
  from public.admin_orders o
  where o.customer_id = c.id
    and o.customer_is_agent = true
);

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'customers_customer_type_check'
      and conrelid = 'public.customers'::regclass
  ) then
    alter table public.customers
      add constraint customers_customer_type_check
      check (customer_type in ('school', 'agent', 'individual'));
  end if;
end
$$;

create index if not exists customers_type_name_idx
  on public.customers(customer_type, name);

notify pgrst, 'reload schema';
