alter table public.customers
  add column if not exists contact_person text not null default ''
    check (char_length(contact_person) <= 180);

alter table public.admin_orders
  add column if not exists contact_person text not null default ''
    check (char_length(contact_person) <= 180);

create or replace function public.create_customer_order_with_contact(
  p_name text,
  p_email text,
  p_phone text,
  p_school text,
  p_location text,
  p_notes text,
  p_items jsonb,
  p_amount_paid numeric,
  p_order_source text,
  p_pricing_status text,
  p_payment_method text,
  p_contact_person text
)
returns table (order_id uuid, customer_id uuid, total_amount numeric)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_created record;
  v_contact_person text := trim(coalesce(p_contact_person, ''));
begin
  if nullif(trim(p_name), '') is null
    or char_length(trim(p_name)) > 180
    or v_contact_person = ''
    or char_length(v_contact_person) > 180
    or nullif(trim(p_email), '') is null
    or lower(trim(p_email)) !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    or nullif(trim(p_phone), '') is null
    or char_length(trim(p_phone)) > 40
    or nullif(trim(p_location), '') is null
    or char_length(trim(p_location)) > 180 then
    raise exception 'Customer name, contact person, valid email, phone, and location are required.';
  end if;

  select * into v_created
  from public.create_customer_order_v2(
    p_name,
    p_email,
    p_phone,
    p_school,
    p_location,
    p_notes,
    p_items,
    p_amount_paid,
    p_order_source,
    p_pricing_status,
    p_payment_method
  );

  update public.customers
  set contact_person = v_contact_person,
      updated_at = now()
  where id = v_created.customer_id;

  update public.admin_orders
  set contact_person = v_contact_person
  where id = v_created.order_id;

  return query select v_created.order_id, v_created.customer_id, v_created.total_amount;
end;
$$;

create or replace function public.create_customer_order_for_existing_customer_with_contact(
  p_customer_id uuid,
  p_name text,
  p_email text,
  p_phone text,
  p_school text,
  p_location text,
  p_notes text,
  p_items jsonb,
  p_amount_paid numeric,
  p_order_source text,
  p_pricing_status text,
  p_payment_method text,
  p_contact_person text
)
returns table (order_id uuid, customer_id uuid, total_amount numeric)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_created record;
  v_contact_person text := trim(coalesce(p_contact_person, ''));
begin
  if nullif(trim(p_name), '') is null
    or char_length(trim(p_name)) > 180
    or v_contact_person = ''
    or char_length(v_contact_person) > 180
    or nullif(trim(p_email), '') is null
    or lower(trim(p_email)) !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    or nullif(trim(p_phone), '') is null
    or char_length(trim(p_phone)) > 40
    or nullif(trim(p_location), '') is null
    or char_length(trim(p_location)) > 180 then
    raise exception 'Customer name, contact person, valid email, phone, and location are required.';
  end if;

  select * into v_created
  from public.create_customer_order_for_existing_customer(
    p_customer_id,
    p_name,
    p_email,
    p_phone,
    p_school,
    p_location,
    p_notes,
    p_items,
    p_amount_paid,
    p_order_source,
    p_pricing_status,
    p_payment_method
  );

  update public.customers
  set name = trim(p_name),
      email = lower(trim(p_email)),
      phone = trim(p_phone),
      school = trim(coalesce(p_school, '')),
      location = trim(p_location),
      contact_person = v_contact_person,
      updated_at = now()
  where id = p_customer_id;

  update public.admin_orders
  set contact_person = v_contact_person
  where id = v_created.order_id;

  return query select v_created.order_id, p_customer_id, v_created.total_amount;
end;
$$;

create or replace function public.create_customer_text_request_with_contact(
  p_name text,
  p_email text,
  p_phone text,
  p_school text,
  p_location text,
  p_request text,
  p_contact_person text
)
returns table (order_id uuid, customer_id uuid, total_amount numeric)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_created record;
  v_contact_person text := trim(coalesce(p_contact_person, ''));
begin
  if nullif(trim(p_name), '') is null
    or char_length(trim(p_name)) > 180
    or v_contact_person = ''
    or char_length(v_contact_person) > 180
    or nullif(trim(p_email), '') is null
    or lower(trim(p_email)) !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    or nullif(trim(p_phone), '') is null
    or char_length(trim(p_phone)) > 40
    or nullif(trim(p_location), '') is null
    or char_length(trim(p_location)) > 180 then
    raise exception 'Customer name, contact person, valid email, phone, and location are required.';
  end if;

  select * into v_created
  from public.create_customer_text_request(
    p_name,
    p_email,
    p_phone,
    p_school,
    p_location,
    p_request
  );

  update public.customers
  set contact_person = v_contact_person,
      updated_at = now()
  where id = v_created.customer_id;

  update public.admin_orders
  set contact_person = v_contact_person
  where id = v_created.order_id;

  return query select v_created.order_id, v_created.customer_id, v_created.total_amount;
end;
$$;

revoke all on function public.create_customer_order_with_contact(text, text, text, text, text, text, jsonb, numeric, text, text, text, text) from public, anon, authenticated;
revoke all on function public.create_customer_order_for_existing_customer_with_contact(uuid, text, text, text, text, text, text, jsonb, numeric, text, text, text, text) from public, anon, authenticated;
revoke all on function public.create_customer_text_request_with_contact(text, text, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.create_customer_order(text, text, text, text, text, text, jsonb, numeric) from service_role;
revoke all on function public.create_customer_order_v2(text, text, text, text, text, text, jsonb, numeric, text, text, text) from service_role;
revoke all on function public.create_customer_order_for_existing_customer(uuid, text, text, text, text, text, text, jsonb, numeric, text, text, text) from service_role;
revoke all on function public.create_customer_text_request(text, text, text, text, text, text) from service_role;
grant execute on function public.create_customer_order_with_contact(text, text, text, text, text, text, jsonb, numeric, text, text, text, text) to service_role;
grant execute on function public.create_customer_order_for_existing_customer_with_contact(uuid, text, text, text, text, text, text, jsonb, numeric, text, text, text, text) to service_role;
grant execute on function public.create_customer_text_request_with_contact(text, text, text, text, text, text, text) to service_role;

notify pgrst, 'reload schema';
