alter table public.stock_movements
  add column if not exists order_id uuid references public.admin_orders(id) on delete set null;

alter table public.stock_movements
  drop constraint if exists stock_movements_quantity_check;

alter table public.stock_movements
  add constraint stock_movements_quantity_check
  check (
    (movement_type = 'adjustment' and quantity <> 0)
    or (movement_type <> 'adjustment' and quantity > 0)
  );

create index if not exists stock_movements_book_id_idx
  on public.stock_movements(book_id);

create index if not exists stock_movements_order_id_idx
  on public.stock_movements(order_id);

insert into public.stock_movements (
  order_id, book_id, book_title, movement_type, quantity, notes
)
select
  o.id,
  i.book_id,
  max(i.book_title),
  'supplied',
  sum(i.quantity)::integer,
  'Backfilled supplied order'
from public.admin_orders o
join public.admin_order_items i on i.order_id = o.id
where o.supply_status = 'supplied'
  and i.book_id is not null
  and not exists (
    select 1
    from public.stock_movements m
    where m.order_id = o.id
      and m.book_id = i.book_id
      and m.movement_type = 'supplied'
  )
group by o.id, i.book_id;

create or replace function public.admin_stock_balances()
returns table (book_id text, book_title text, available_quantity bigint)
language sql
security definer
set search_path = public, pg_temp
as $$
  select
    m.book_id,
    max(m.book_title) as book_title,
    sum(
      case
        when m.movement_type = 'supplied' then -m.quantity
        else m.quantity
      end
    )::bigint as available_quantity
  from public.stock_movements m
  where m.book_id is not null
  group by m.book_id;
$$;

revoke all on function public.admin_stock_balances() from public, anon, authenticated;
grant execute on function public.admin_stock_balances() to service_role;

create or replace function public.apply_admin_order_stock_transition()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_required record;
  v_available bigint;
begin
  if new.supply_status is not distinct from old.supply_status then
    return new;
  end if;

  if new.supply_status = 'supplied' then
    for v_required in
      select i.book_id, max(i.book_title) as book_title, sum(i.quantity)::integer as quantity
      from public.admin_order_items i
      where i.order_id = new.id
        and i.book_id is not null
      group by i.book_id
      order by i.book_id
    loop
      perform pg_advisory_xact_lock(hashtextextended(v_required.book_id, 0));

      select coalesce(sum(
        case
          when m.movement_type = 'supplied' then -m.quantity
          else m.quantity
        end
      ), 0)
      into v_available
      from public.stock_movements m
      where m.book_id = v_required.book_id;

      if v_available < v_required.quantity then
        raise exception 'Insufficient stock for % (available %, requested %).',
          v_required.book_title, v_available, v_required.quantity;
      end if;

      insert into public.stock_movements (
        order_id, book_id, book_title, movement_type, quantity, notes
      )
      values (
        new.id,
        v_required.book_id,
        v_required.book_title,
        'supplied',
        v_required.quantity,
        'Deducted when order was marked supplied'
      );
    end loop;
  elsif old.supply_status = 'supplied' then
    insert into public.stock_movements (
      order_id, book_id, book_title, movement_type, quantity, notes
    )
    select
      new.id,
      i.book_id,
      max(i.book_title),
      'incoming',
      sum(i.quantity)::integer,
      'Restocked after order supply status was changed'
    from public.admin_order_items i
    where i.order_id = new.id
      and i.book_id is not null
    group by i.book_id;
  end if;

  return new;
end;
$$;

drop trigger if exists admin_orders_stock_transition on public.admin_orders;
create trigger admin_orders_stock_transition
before update of supply_status on public.admin_orders
for each row
execute function public.apply_admin_order_stock_transition();

revoke all on function public.apply_admin_order_stock_transition() from public, anon, authenticated;

notify pgrst, 'reload schema';
