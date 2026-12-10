alter table public.admin_orders
  add column if not exists fulfillment_status text not null default 'new'
    check (fulfillment_status in ('new', 'confirmed', 'preparing', 'supplied', 'received', 'cancelled')),
  add column if not exists delivery_issue_status text not null default 'none'
    check (delivery_issue_status in ('none', 'open', 'resolved')),
  add column if not exists delivery_issue_message text not null default '',
  add column if not exists delivery_issue_reported_at timestamptz,
  add column if not exists delivery_issue_resolved_at timestamptz;

update public.admin_orders
set fulfillment_status = case
  when supply_status = 'cancelled' then 'cancelled'
  when supply_status = 'supplied' and customer_confirmed_at is not null then 'received'
  when supply_status = 'supplied' then 'supplied'
  else 'confirmed'
end;

create table if not exists public.admin_order_credit_requests (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.admin_orders(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  amount numeric(10, 2) not null check (amount > 0),
  notes text not null default '',
  status text not null default 'requested' check (status in ('requested', 'approved', 'rejected')),
  reviewed_by text not null default '',
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists admin_order_credit_requests_order_created_idx
  on public.admin_order_credit_requests(order_id, created_at desc);
create unique index if not exists admin_order_credit_requests_one_active_per_order_idx
  on public.admin_order_credit_requests(order_id)
  where status in ('requested', 'approved');

alter table public.admin_order_credit_requests enable row level security;
revoke all on public.admin_order_credit_requests from anon, authenticated;
grant all on public.admin_order_credit_requests to service_role;

create or replace function public.enforce_order_fulfillment_workflow()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    if new.fulfillment_status <> 'new' or new.supply_status <> 'yet_to_supply' then
      raise exception 'New orders must start in the new, not-yet-supplied state.';
    end if;
    return new;
  end if;

  if new.supply_status is distinct from old.supply_status then
    if new.supply_status = 'supplied' then
      if old.fulfillment_status <> 'preparing' then
        raise exception 'Confirm and prepare the order before marking it supplied.';
      end if;
      new.fulfillment_status := 'supplied';
    elsif new.supply_status = 'cancelled' then
      new.fulfillment_status := 'cancelled';
      new.receipt_confirmation_token_hash := null;
      new.customer_confirmed_at := null;
    elsif old.supply_status = 'supplied' and new.supply_status = 'yet_to_supply' then
      new.fulfillment_status := 'confirmed';
      new.customer_confirmed_at := null;
      new.receipt_confirmation_token_hash := null;
      new.receipt_confirmation_sent_at := null;
    elsif old.supply_status = 'cancelled' and new.supply_status = 'yet_to_supply' then
      new.fulfillment_status := 'new';
    end if;
  elsif new.fulfillment_status is distinct from old.fulfillment_status then
    if old.fulfillment_status = 'new' and new.fulfillment_status = 'confirmed' then
      null;
    elsif old.fulfillment_status = 'confirmed' and new.fulfillment_status = 'preparing' then
      null;
    elsif old.fulfillment_status = 'supplied'
      and new.fulfillment_status = 'received'
      and new.customer_confirmed_at is not null
      and new.delivery_issue_status <> 'open' then
      null;
    elsif new.fulfillment_status in ('supplied', 'received', 'cancelled') then
      raise exception 'Supply, receipt, and cancellation statuses must use their authorized workflow actions.';
    else
      raise exception 'Order status must advance from new to confirmed to preparing.';
    end if;
  end if;

  if new.customer_confirmed_at is distinct from old.customer_confirmed_at then
    if new.customer_confirmed_at is not null
      and (new.supply_status <> 'supplied' or new.delivery_issue_status = 'open') then
      raise exception 'Receipt can only be confirmed after supply, and not while a delivery issue is open.';
    end if;
    if new.customer_confirmed_at is not null then
      new.fulfillment_status := 'received';
    elsif new.supply_status = 'supplied' then
      new.fulfillment_status := 'supplied';
    end if;
  end if;

  if new.delivery_issue_status = 'open' and new.customer_confirmed_at is not null then
    raise exception 'A delivery issue cannot be opened after receipt has been confirmed.';
  end if;

  return new;
end;
$$;

drop trigger if exists admin_orders_enforce_fulfillment on public.admin_orders;
create trigger admin_orders_enforce_fulfillment
before insert or update of supply_status, fulfillment_status, customer_confirmed_at, delivery_issue_status
on public.admin_orders
for each row execute function public.enforce_order_fulfillment_workflow();

create or replace function public.enforce_customer_payment_after_receipt()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.admin_orders%rowtype;
begin
  if new.submitted_by = 'customer' then
    select * into v_order
    from public.admin_orders
    where id = new.order_id
    for update;
    if not found or new.customer_id is distinct from v_order.customer_id then
      raise exception 'The payment does not belong to this customer order.';
    end if;
    if v_order.supply_status <> 'supplied'
      or v_order.customer_confirmed_at is null
      or v_order.delivery_issue_status = 'open' then
      raise exception 'Payment is available only after the customer confirms receipt of the supplied order.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists admin_order_payments_require_receipt on public.admin_order_payments;
create trigger admin_order_payments_require_receipt
before insert or update of order_id, customer_id, status, submitted_by
on public.admin_order_payments
for each row execute function public.enforce_customer_payment_after_receipt();

create or replace function public.confirm_customer_order_receipt(
  p_order_id uuid,
  p_customer_id uuid default null,
  p_token_hash text default null
)
returns timestamptz
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_confirmed_at timestamptz := now();
  v_order public.admin_orders%rowtype;
begin
  select * into v_order
  from public.admin_orders
  where id = p_order_id
    and supply_status = 'supplied'
    and customer_confirmed_at is null
    and delivery_issue_status <> 'open'
    and (
      (p_customer_id is not null and customer_id = p_customer_id)
      or (p_token_hash is not null and receipt_confirmation_token_hash = p_token_hash)
    )
  for update;
  if not found then
    raise exception 'Receipt confirmation is unavailable for this order.';
  end if;

  update public.admin_orders
  set customer_confirmed_at = v_confirmed_at,
      fulfillment_status = 'received',
      receipt_confirmation_token_hash = null
  where id = p_order_id;
  return v_confirmed_at;
end;
$$;

create or replace function public.report_customer_delivery_issue(
  p_order_id uuid,
  p_customer_id uuid,
  p_message text
)
returns timestamptz
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_reported_at timestamptz := now();
begin
  if nullif(trim(p_message), '') is null or char_length(trim(p_message)) > 2000 then
    raise exception 'Describe the delivery issue in 1 to 2,000 characters.';
  end if;

  update public.admin_orders
  set delivery_issue_status = 'open',
      delivery_issue_message = trim(p_message),
      delivery_issue_reported_at = v_reported_at,
      receipt_confirmation_token_hash = null
  where id = p_order_id
    and customer_id = p_customer_id
    and supply_status = 'supplied'
    and customer_confirmed_at is null
    and delivery_issue_status <> 'open';
  if not found then
    raise exception 'A delivery issue can only be reported for a supplied order awaiting receipt confirmation.';
  end if;
  return v_reported_at;
end;
$$;

create or replace function public.request_customer_order_credit(
  p_order_id uuid,
  p_customer_id uuid,
  p_notes text default ''
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.admin_orders%rowtype;
  v_balance numeric(10, 2);
  v_request_id uuid;
begin
  select * into v_order
  from public.admin_orders
  where id = p_order_id and customer_id = p_customer_id
  for update;
  if not found then raise exception 'Order was not found.'; end if;
  if v_order.supply_status <> 'supplied'
    or v_order.customer_confirmed_at is null
    or v_order.delivery_issue_status = 'open'
    or v_order.pricing_status <> 'confirmed' then
    raise exception 'Credit can be requested only after receipt is confirmed and the order price is confirmed.';
  end if;
  if char_length(coalesce(p_notes, '')) > 500 then
    raise exception 'Credit request notes must be 500 characters or fewer.';
  end if;

  select greatest(
    0,
    v_order.total_amount
      - coalesce(sum(p.amount) filter (where p.status = 'confirmed'), 0)
      - coalesce(sum(p.amount) filter (where p.status = 'pending'), 0)
  )
  into v_balance
  from public.admin_order_payments p
  where p.order_id = p_order_id;
  if v_balance <= 0 then raise exception 'There is no balance remaining to request credit for.'; end if;

  insert into public.admin_order_credit_requests(order_id, customer_id, amount, notes)
  values (p_order_id, p_customer_id, v_balance, trim(coalesce(p_notes, '')))
  returning id into v_request_id;
  return v_request_id;
end;
$$;

revoke all on function public.enforce_order_fulfillment_workflow() from public, anon, authenticated;
revoke all on function public.enforce_customer_payment_after_receipt() from public, anon, authenticated;
revoke all on function public.confirm_customer_order_receipt(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.report_customer_delivery_issue(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.request_customer_order_credit(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.confirm_customer_order_receipt(uuid, uuid, text) to service_role;
grant execute on function public.report_customer_delivery_issue(uuid, uuid, text) to service_role;
grant execute on function public.request_customer_order_credit(uuid, uuid, text) to service_role;
grant execute on function public.enforce_order_fulfillment_workflow() to service_role;
grant execute on function public.enforce_customer_payment_after_receipt() to service_role;

notify pgrst, 'reload schema';
