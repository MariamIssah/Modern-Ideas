create table if not exists public.customer_access_request_limits (
  email_hash text primary key check (email_hash ~ '^[0-9a-f]{64}$'),
  requested_at timestamptz not null
);

create index if not exists customer_access_request_limits_requested_at_idx
  on public.customer_access_request_limits(requested_at);

alter table public.customer_access_request_limits enable row level security;
revoke all on public.customer_access_request_limits from public, anon, authenticated;

create or replace function public.claim_customer_access_request(p_email_hash text)
returns table (allowed boolean, retry_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_now timestamptz := clock_timestamp();
  v_requested_at timestamptz;
begin
  if p_email_hash is null or p_email_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid customer access request key.';
  end if;

  delete from public.customer_access_request_limits
  where requested_at <= v_now - interval '1 hour';

  insert into public.customer_access_request_limits (email_hash, requested_at)
  values (p_email_hash, v_now)
  on conflict (email_hash) do update
    set requested_at = excluded.requested_at
    where customer_access_request_limits.requested_at <= v_now - interval '1 hour'
  returning requested_at into v_requested_at;

  if found then
    return query select true, null::timestamptz;
    return;
  end if;

  select limits.requested_at + interval '1 hour'
  into v_requested_at
  from public.customer_access_request_limits as limits
  where limits.email_hash = p_email_hash;

  return query select false, v_requested_at;
end;
$function$;

revoke all on function public.claim_customer_access_request(text) from public, anon, authenticated;
grant execute on function public.claim_customer_access_request(text) to service_role;
