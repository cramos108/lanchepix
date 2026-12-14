-- Rollback of supabase/rls_lockdown.sql
-- Restores the pre-lockdown permissive policies, including live-only names
-- that were never in schema.sql. This re-opens every tenant table.
-- Use only to undo a test apply. Do not run on production unless you
-- intend to return to using(true) access for anon/public.
--
-- Keeps claim_legacy_vendor, legacy_vendor_claims, and legacy_claim_config
-- unless you uncomment the optional drops at the bottom. The tightened claim
-- RPC is safe to leave in place while using(true) is back.
-- Drops owner_id/plan triggers so the restored using(true) policies match
-- pre-lockdown write behavior. Policy loop also drops vendor_id-only names
-- (products_* / sales_* / customers_* / settings_* / device_sessions_*)
-- and pairing_codes_select_owner_mgr.
-- Restores 24h pairing_codes.expires_at default. Leaves used_at/used_by.

drop trigger if exists products_force_owner_id on public.products;
drop trigger if exists sales_force_owner_id on public.sales;
drop trigger if exists customers_force_owner_id on public.customers;
drop trigger if exists settings_force_owner_id on public.settings;
drop trigger if exists settings_lock_plan on public.settings;

-- Mirror lock_plan body if the function is left in place (trigger is dropped).
create or replace function public.lanchepix_settings_lock_plan()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if coalesce(auth.role(), '') = 'service_role'
     or current_user in ('postgres', 'supabase_admin', 'service_role')
     or (auth.uid() is null and current_setting('request.jwt.claims', true) is null)
  then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.plan := 'free';
  else
    new.plan := old.plan;
  end if;
  return new;
end;
$$;

-- Drop lock-down policies (same table set as the forward migration)
do $$
declare
  r record;
begin
  for r in
    select schemaname, tablename, policyname
    from pg_policies
    where schemaname = 'public'
      and tablename in (
        'products', 'sales', 'customers', 'settings',
        'pairing_codes', 'device_sessions', 'store_pairs', 'vendor_members',
        'legacy_vendor_claims', 'legacy_claim_config', 'pairing_attempts'
      )
  loop
    execute format('drop policy if exists %I on %I.%I', r.policyname, r.schemaname, r.tablename);
  end loop;
end $$;

alter table public.products enable row level security;
alter table public.sales enable row level security;
alter table public.customers enable row level security;
alter table public.settings enable row level security;
alter table public.pairing_codes enable row level security;

-- schema.sql names
create policy "lanchepix_products_anon" on public.products
  for all to anon, authenticated using (true) with check (true);
create policy "lanchepix_sales_anon" on public.sales
  for all to anon, authenticated using (true) with check (true);
create policy "lanchepix_customers_anon" on public.customers
  for all to anon, authenticated using (true) with check (true);
create policy "lanchepix_settings_anon" on public.settings
  for all to anon, authenticated using (true) with check (true);
create policy "lanchepix_settings_pix_read" on public.settings
  for select to anon, authenticated using (true);
create policy "lanchepix_pairing_codes_anon" on public.pairing_codes
  for all to anon, authenticated using (true) with check (true);

-- Live-only permissive policies (not in schema.sql; OR'd with the ones above)
create policy "Open access for products" on public.products
  for all to public using (true) with check (true);
create policy "Open access for sales" on public.sales
  for all to public using (true) with check (true);
create policy "Open access for customers" on public.customers
  for all to public using (true) with check (true);
create policy "Allow full access" on public.settings
  for all to public using (true);
create policy "Allow read access to settings by ownerId" on public.settings
  for select to public using (true);
create policy "Allow access to pairing_codes" on public.pairing_codes
  for all to public using (true) with check (true);

do $$
begin
  if to_regclass('public.device_sessions') is not null then
    execute 'alter table public.device_sessions enable row level security';
    execute $p$
      create policy "lanchepix_device_sessions_anon" on public.device_sessions
        for all to anon, authenticated using (true) with check (true)
    $p$;
    execute 'grant select, insert, update, delete on public.device_sessions to anon, authenticated';
  end if;
end $$;

-- store_pairs: unused by the app; restore live policies
do $$
begin
  if to_regclass('public.store_pairs') is not null then
    execute 'alter table public.store_pairs enable row level security';
    execute $p$
      create policy "Allow store pair creation" on public.store_pairs
        for insert to public
        with check (auth.uid() = owner_id)
    $p$;
    execute $p$
      create policy "Allow store pair lookup" on public.store_pairs
        for select to public
        using (true)
    $p$;
    execute 'grant select, insert, update, delete on public.store_pairs to anon, authenticated';
  end if;
end $$;

grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on
  public.products,
  public.sales,
  public.customers,
  public.settings,
  public.pairing_codes
to anon, authenticated;

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'pairing_codes'
      and column_name = 'expires_at'
  ) then
    execute $d$
      alter table public.pairing_codes
        alter column expires_at set default (now() + interval '24 hours')
    $d$;
  end if;
end $$;

-- Optional: keep vendor_members / RPCs / claim allowlist in place (harmless
-- while using(true) is back). Uncomment to remove them too.
-- drop function if exists public.lanchepix_settings_lock_plan();
-- drop function if exists public.lanchepix_force_owner_id();
-- drop function if exists public.redeem_pairing_code(text);
-- drop function if exists public.claim_legacy_vendor(uuid);
-- drop function if exists public.helper_can_edit_prices(uuid);
-- drop function if exists public.can_access_vendor(uuid, uuid);
-- drop function if exists public.vendor_member_role(uuid);
-- drop function if exists public.is_vendor_member(uuid);
-- drop table if exists public.pairing_attempts;
-- alter table public.pairing_codes drop column if exists used_at;
-- alter table public.pairing_codes drop column if exists used_by;
-- drop table if exists public.legacy_vendor_claims;
-- drop table if exists public.legacy_claim_config;
-- drop table if exists public.vendor_members;
