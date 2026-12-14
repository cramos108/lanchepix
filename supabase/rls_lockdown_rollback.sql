-- Rollback of supabase/rls_lockdown.sql
-- Restores exactly the 11 live open policies and table grants. Use only to
-- undo a test apply. Do not run on production unless you intend to return
-- to using(true) access for anon/public on those tables.
--
-- Restores:
--   customers  "Open access for customers" (public, ALL, true/true)
--              lanchepix_customers_anon (anon+authenticated, ALL, true/true)
--   products   "Open access for products" / lanchepix_products_anon
--   sales      "Open access for sales" / lanchepix_sales_anon
--   settings   "Allow full access" (public, ALL, using true, no check)
--              "Allow read access to settings by ownerId" (public, SELECT, true)
--   pairing_codes "Allow access to pairing_codes" (public, ALL, true/true)
--   store_pairs "Allow store pair creation" (public, INSERT, check auth.uid() = owner_id)
--               "Allow store pair lookup" (public, SELECT, true)
--   Full table privileges (SELECT, INSERT, UPDATE, DELETE, TRUNCATE,
--   REFERENCES, TRIGGER) for anon and authenticated on those tables.
--   Default privileges for future tables in public.
--   Drops the new owner_id / plan-lock triggers.
--
-- Does NOT undo:
--   added columns
--   widened sales_status_check
--   unique settings.vendor_id
--   the new functions and tables
--   backfilled owner_id values
--   used_at / used_by columns
--
-- Does NOT create lanchepix_settings_anon, lanchepix_settings_pix_read,
-- lanchepix_pairing_codes_anon, or lanchepix_device_sessions_anon.
-- device_sessions does not exist in the live database; if this script created
-- it, it stays locked (no anon grants, member-only policies).

drop trigger if exists products_force_owner_id on public.products;
drop trigger if exists sales_force_owner_id on public.sales;
drop trigger if exists customers_force_owner_id on public.customers;
drop trigger if exists settings_force_owner_id on public.settings;
drop trigger if exists settings_lock_plan on public.settings;

-- Drop lock-down policies only on tables that get the 11 live policies.
-- Leave vendor_members, pairing_attempts, legacy_*, and device_sessions locked.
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
        'pairing_codes', 'store_pairs'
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

create policy "Open access for customers" on public.customers
  for all to public using (true) with check (true);
create policy "lanchepix_customers_anon" on public.customers
  for all to anon, authenticated using (true) with check (true);

create policy "Open access for products" on public.products
  for all to public using (true) with check (true);
create policy "lanchepix_products_anon" on public.products
  for all to anon, authenticated using (true) with check (true);

create policy "Open access for sales" on public.sales
  for all to public using (true) with check (true);
create policy "lanchepix_sales_anon" on public.sales
  for all to anon, authenticated using (true) with check (true);

create policy "Allow full access" on public.settings
  for all to public using (true);
create policy "Allow read access to settings by ownerId" on public.settings
  for select to public using (true);

create policy "Allow access to pairing_codes" on public.pairing_codes
  for all to public using (true) with check (true);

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
    execute 'grant all on table public.store_pairs to anon, authenticated';
  end if;
end $$;

-- device_sessions is not in the live database. Keep it locked if present.
do $$
begin
  if to_regclass('public.device_sessions') is not null then
    execute 'alter table public.device_sessions enable row level security';
    execute 'revoke all on table public.device_sessions from anon, public';
  end if;
end $$;

grant usage on schema public to anon, authenticated;
grant all on table
  public.products,
  public.sales,
  public.customers,
  public.settings,
  public.pairing_codes
to anon, authenticated;

alter default privileges in schema public
  grant all on tables to anon, authenticated, public;
