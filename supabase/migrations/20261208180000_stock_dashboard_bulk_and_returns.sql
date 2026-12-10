alter table public.stock_movements
  add column if not exists return_id uuid references public.admin_order_returns(id) on delete set null;

alter table public.stock_movements
  drop constraint if exists stock_movements_movement_type_check;

alter table public.stock_movements
  add constraint stock_movements_movement_type_check
  check (movement_type in ('incoming', 'supplied', 'adjustment', 'returned'));

create unique index if not exists stock_movements_return_book_idx
  on public.stock_movements(return_id, book_id)
  where movement_type = 'returned' and return_id is not null and book_id is not null;

insert into public.stock_movements (
  return_id, order_id, book_id, book_title, movement_type, quantity, notes
)
select
  r.id,
  r.order_id,
  i.book_id,
  max(ri.book_title),
  'returned',
  sum(ri.quantity)::integer,
  'Backfilled confirmed return'
from public.admin_order_returns r
join public.admin_order_return_items ri on ri.return_id = r.id
join public.admin_order_items i on i.id = ri.order_item_id
where r.status = 'received'
  and i.book_id is not null
  and not exists (
    select 1
    from public.stock_movements m
    where m.return_id = r.id
      and m.book_id = i.book_id
      and m.movement_type = 'returned'
  )
group by r.id, r.order_id, i.book_id;

create or replace function public.record_returned_books_in_stock()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.status = 'received' and old.status is distinct from new.status then
    insert into public.stock_movements (
      return_id, order_id, book_id, book_title, movement_type, quantity, notes
    )
    select
      new.id,
      new.order_id,
      i.book_id,
      max(ri.book_title),
      'returned',
      sum(ri.quantity)::integer,
      'Added to stock when returned books were confirmed received'
    from public.admin_order_return_items ri
    join public.admin_order_items i on i.id = ri.order_item_id
    where ri.return_id = new.id
      and i.book_id is not null
    group by i.book_id
    on conflict (return_id, book_id)
      where movement_type = 'returned' and return_id is not null and book_id is not null
      do nothing;
  end if;

  return new;
end;
$$;

drop trigger if exists admin_order_returns_stock_received on public.admin_order_returns;
create trigger admin_order_returns_stock_received
after update of status on public.admin_order_returns
for each row
execute function public.record_returned_books_in_stock();

revoke all on function public.record_returned_books_in_stock() from public, anon, authenticated;

create or replace function public.admin_stock_summary()
returns table (
  total_available bigint,
  total_incoming bigint,
  total_supplied bigint,
  total_returned bigint,
  net_adjustments bigint
)
language sql
security definer
set search_path = public, pg_temp
as $$
  select
    coalesce(sum(case when m.movement_type = 'supplied' then -m.quantity else m.quantity end), 0)::bigint,
    coalesce(sum(case when m.movement_type = 'incoming' then m.quantity else 0 end), 0)::bigint,
    coalesce(sum(case when m.movement_type = 'supplied' then m.quantity else 0 end), 0)::bigint,
    coalesce(sum(case when m.movement_type = 'returned' then m.quantity else 0 end), 0)::bigint,
    coalesce(sum(case when m.movement_type = 'adjustment' then m.quantity else 0 end), 0)::bigint
  from public.stock_movements m
  where m.book_id is not null;
$$;

revoke all on function public.admin_stock_summary() from public, anon, authenticated;
grant execute on function public.admin_stock_summary() to service_role;

notify pgrst, 'reload schema';
