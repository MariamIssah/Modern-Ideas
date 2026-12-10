create or replace function public.enforce_order_payment_balance()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order_total numeric(10, 2);
  v_other_payments numeric(10, 2);
begin
  if tg_op = 'UPDATE' and new.order_id is distinct from old.order_id then
    raise exception 'A payment cannot be moved to another order.';
  end if;

  select total_amount
  into v_order_total
  from public.admin_orders
  where id = new.order_id
  for update;
  if not found then
    raise exception 'The payment order was not found.';
  end if;

  if new.status in ('pending', 'confirmed') then
    select coalesce(sum(amount), 0)
    into v_other_payments
    from public.admin_order_payments
    where order_id = new.order_id
      and status in ('pending', 'confirmed')
      and id is distinct from new.id;

    if v_other_payments + new.amount > v_order_total then
      raise exception 'Payment exceeds the remaining order balance.';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists admin_order_payments_validate_balance on public.admin_order_payments;
create trigger admin_order_payments_validate_balance
before insert or update of order_id, amount, status
on public.admin_order_payments
for each row execute function public.enforce_order_payment_balance();

revoke all on function public.enforce_order_payment_balance() from public, anon, authenticated;
grant execute on function public.enforce_order_payment_balance() to service_role;

notify pgrst, 'reload schema';
