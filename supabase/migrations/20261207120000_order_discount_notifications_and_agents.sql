alter table public.admin_orders
  add column if not exists customer_is_agent boolean not null default false;

create or replace function public.finalize_customer_order_pricing_with_agent(
  p_order_id uuid,
  p_items jsonb,
  p_customer_is_agent boolean
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.finalize_customer_order_pricing(p_order_id, p_items);
  update public.admin_orders
  set customer_is_agent = p_customer_is_agent
  where id = p_order_id;
  return true;
end;
$$;

revoke all on function public.finalize_customer_order_pricing_with_agent(uuid, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.finalize_customer_order_pricing_with_agent(uuid, jsonb, boolean) to service_role;

create or replace function public.apply_customer_order_discount_with_agent(
  p_order_id uuid,
  p_discount_percent numeric,
  p_customer_is_agent boolean
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.apply_customer_order_discount(p_order_id, p_discount_percent);
  update public.admin_orders
  set customer_is_agent = p_customer_is_agent
  where id = p_order_id;
  return true;
end;
$$;

revoke all on function public.apply_customer_order_discount_with_agent(uuid, numeric, boolean) from public, anon, authenticated;
grant execute on function public.apply_customer_order_discount_with_agent(uuid, numeric, boolean) to service_role;

notify pgrst, 'reload schema';
