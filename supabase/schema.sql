-- Pix da ConfianÃ§a â€” schema Supabase (PostgreSQL)
-- Cole e execute no SQL Editor: https://supabase.com/dashboard/project/kvkjidfwkugjhxddpiam/sql
-- Este app Ã© offline-first: o celular grava no IndexedDB e sincroniza aqui quando houver internet.

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- Tabelas
-- ---------------------------------------------------------------------------

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null,
  name text not null,
  price_cents integer not null check (price_cents >= 0),
  price_mode text not null default 'fixed',
  image_data text,
  category text not null default 'Salgados',
  stock integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.sales (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null,
  product_id uuid references public.products (id) on delete set null,
  product_name text not null,
  quantity integer not null default 1 check (quantity > 0),
  unit_price_cents integer not null check (unit_price_cents >= 0),
  total_cents integer not null check (total_cents >= 0),
  extra_cents integer not null default 0,
  price_mode text,
  status text not null check (status in ('pending', 'paid', 'cancelled', 'perda', 'pago', 'a_receber', 'cancelado')),
  customer_phone text,
  customer_name text,
  notes text,
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null,
  phone text not null,
  name text not null default '',
  stamps integer not null default 0 check (stamps >= 0),
  total_stamps integer not null default 0,
  rewards_claimed integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (vendor_id, phone)
);

create table if not exists public.settings (
  vendor_id uuid primary key,
  store_name text not null default 'Meu Lanche',
  pix_key text not null default '',
  merchant_name text not null default '',
  merchant_city text not null default '',
  whatsapp text not null default '',
  reward_label text not null default '1 lanche grÃ¡tis',
  stamps_required integer not null default 10,
  plan text not null default 'free' check (plan in ('free', 'pro', 'equipe')),
  updated_at timestamptz not null default now()
);

alter table public.settings add column if not exists plan text not null default 'free';
alter table public.settings add column if not exists business_type text not null default 'alimentacao';
alter table public.settings add column if not exists allow_helper_edit_prices boolean not null default false;
alter table public.settings add column if not exists currency text not null default 'BRL';
alter table public.settings add column if not exists language text not null default 'pt';
alter table public.settings add column if not exists payment_link text not null default '';
alter table public.settings add column if not exists chave_pix text not null default '';
update public.settings set chave_pix = pix_key where coalesce(chave_pix, '') = '' and coalesce(pix_key, '') <> '';
alter table public.settings drop constraint if exists settings_plan_check;
alter table public.settings add constraint settings_plan_check check (plan in ('free', 'pro', 'equipe'));
alter table public.products add column if not exists price_mode text not null default 'fixed';
alter table public.products add column if not exists image_data text;
alter table public.sales add column if not exists extra_cents integer not null default 0;
alter table public.sales add column if not exists price_mode text;
alter table public.sales add column if not exists attendant_name text;
alter table public.sales drop constraint if exists sales_status_check;
alter table public.sales add constraint sales_status_check
  check (status in ('pending', 'paid', 'cancelled', 'perda', 'pago', 'a_receber', 'cancelado'));
-- products, sales, and customers are fetched/written by owner_id.
-- settings uses vendor_id as its primary key. pairing_codes also uses owner_id.
alter table public.products add column if not exists owner_id uuid;
alter table public.sales add column if not exists owner_id uuid;
alter table public.customers add column if not exists owner_id uuid;
update public.products set owner_id = vendor_id where owner_id is distinct from vendor_id;
update public.sales set owner_id = vendor_id where owner_id is distinct from vendor_id;
update public.customers set owner_id = vendor_id where owner_id is distinct from vendor_id;
create index if not exists products_owner_id_idx on public.products (owner_id, updated_at desc);
create index if not exists sales_owner_id_idx on public.sales (owner_id, updated_at desc);
create index if not exists customers_owner_id_idx on public.customers (owner_id);

-- ---------------------------------------------------------------------------
-- Ãndices
-- ---------------------------------------------------------------------------

create index if not exists products_vendor_idx on public.products (vendor_id, updated_at desc);
create index if not exists products_vendor_active_idx on public.products (vendor_id, active) where deleted_at is null;
create index if not exists sales_vendor_status_idx on public.sales (vendor_id, status, created_at desc);
create index if not exists sales_vendor_updated_idx on public.sales (vendor_id, updated_at desc);
create index if not exists customers_vendor_phone_idx on public.customers (vendor_id, phone);

-- ---------------------------------------------------------------------------
-- updated_at automÃ¡tico
-- ---------------------------------------------------------------------------

create or replace function public.lanchepix_touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists products_touch on public.products;
create trigger products_touch before update on public.products
for each row execute function public.lanchepix_touch_updated_at();

drop trigger if exists sales_touch on public.sales;
create trigger sales_touch before update on public.sales
for each row execute function public.lanchepix_touch_updated_at();

drop trigger if exists customers_touch on public.customers;
create trigger customers_touch before update on public.customers
for each row execute function public.lanchepix_touch_updated_at();

drop trigger if exists settings_touch on public.settings;
create trigger settings_touch before update on public.settings
for each row execute function public.lanchepix_touch_updated_at();

-- ---------------------------------------------------------------------------
-- Emparelhamento + sessÃµes + membros
-- ---------------------------------------------------------------------------

create table if not exists public.pairing_codes (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  owner_id uuid not null,
  metadata jsonb default '{}'::jsonb,
  role text,
  chave_pix text not null default '',
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '2 hours'),
  used_at timestamptz,
  used_by uuid
);
alter table public.pairing_codes add column if not exists owner_id uuid;
alter table public.pairing_codes add column if not exists metadata jsonb default '{}'::jsonb;
alter table public.pairing_codes add column if not exists role text;
alter table public.pairing_codes add column if not exists chave_pix text not null default '';

create table if not exists public.device_sessions (
  device_id uuid primary key,
  owner_id uuid not null,
  role text not null default 'ajudante',
  attendant_name text,
  updated_at timestamptz not null default now()
);

create table if not exists public.vendor_members (
  vendor_id uuid not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('dono', 'gerente', 'ajudante')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (vendor_id, user_id)
);

-- Tenant lock-down (authenticated + vendor_members).
-- Exact SQL Editor copy for the live project: supabase/rls_lockdown.sql
-- The lock-down is inlined below so a fresh paste of this file is not open.

alter table public.settings add column if not exists whatsapp text not null default '';
alter table public.settings add column if not exists reward_label text not null default '1 lanche grÃ¡tis';
alter table public.settings add column if not exists stamps_required integer not null default 10;
alter table public.settings add column if not exists logo_url text not null default '';
alter table public.settings add column if not exists instagram_handle text not null default '';
alter table public.settings add column if not exists custom_qr_footer text not null default '';
alter table public.settings add column if not exists updated_at timestamptz not null default now();

-- Run supabase/rls_lockdown.sql in the live SQL Editor (policies, RPCs, revoke anon).
-- Kept as a separate file so production review is a single script.

-- Pix da Confiança — lock tenant data to the owner + paired helpers
-- Project: kvkjidfwkugjhxddpiam (brazil-pix-app)
--
-- BEFORE this script:
--   1. Dashboard → Authentication → Sign In / Providers → Anonymous → Enable
--   2. Vercel env: SUPABASE_SERVICE_ROLE_KEY (server-only, never NEXT_PUBLIC_)
--
-- Run this whole file in the SQL Editor. Do not run it twice in a way that
-- drops vendor_members after devices have claimed; it is idempotent.
--
-- After this script + the matching app deploy:
--   - Owner device opens the app once (anonymous session + claim of a
--     listed pre-migration vendor_id; window is 30 days)
--   - Existing helpers scan a new pairing code once
--   - A second anonymous user cannot claim a claimed, unlisted, or uid-style id
--
-- Rollback: supabase/rls_lockdown_rollback.sql (11 live open policies;
-- device_sessions stays locked).
-- Verify:
--   select tablename, policyname, roles, qual
--   from pg_policies where schemaname = 'public';
--   No row should have qual = 'true' for anon or public.

begin;

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- Align live columns with the app (additive)
-- ---------------------------------------------------------------------------

alter table public.settings add column if not exists whatsapp text not null default '';
alter table public.settings add column if not exists reward_label text not null default '1 lanche grátis';
alter table public.settings add column if not exists stamps_required integer not null default 10;
alter table public.settings add column if not exists plan text not null default 'free';
alter table public.settings add column if not exists business_type text not null default 'alimentacao';
alter table public.settings add column if not exists allow_helper_edit_prices boolean not null default false;
alter table public.settings add column if not exists currency text not null default 'BRL';
alter table public.settings add column if not exists language text not null default 'pt';
alter table public.settings add column if not exists payment_link text not null default '';
alter table public.settings add column if not exists chave_pix text not null default '';
alter table public.settings add column if not exists pix_key text not null default '';
alter table public.settings add column if not exists owner_id uuid;
alter table public.settings add column if not exists user_id uuid;
alter table public.settings add column if not exists vendor_id uuid;
alter table public.settings add column if not exists updated_at timestamptz not null default now();
alter table public.settings add column if not exists logo_url text not null default '';
alter table public.settings add column if not exists instagram_handle text not null default '';
alter table public.settings add column if not exists custom_qr_footer text not null default '';

update public.settings
set chave_pix = pix_key
where coalesce(chave_pix, '') = '' and coalesce(pix_key, '') <> '';

update public.settings
set pix_key = chave_pix
where coalesce(pix_key, '') = '' and coalesce(chave_pix, '') <> '';

update public.settings
set vendor_id = coalesce(vendor_id, owner_id, user_id, id)
where vendor_id is null;

alter table public.settings drop constraint if exists settings_plan_check;
alter table public.settings add constraint settings_plan_check check (plan in ('free', 'pro', 'equipe'));

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'settings_vendor_id_key' and conrelid = 'public.settings'::regclass
  ) then
    alter table public.settings add constraint settings_vendor_id_key unique (vendor_id);
  end if;
exception
  when others then null;
end $$;

alter table public.sales add column if not exists extra_cents integer not null default 0;
alter table public.sales add column if not exists price_mode text;
alter table public.sales add column if not exists attendant_name text;
alter table public.sales add column if not exists owner_id uuid;
alter table public.products add column if not exists owner_id uuid;
alter table public.customers add column if not exists owner_id uuid;
update public.products set owner_id = vendor_id where owner_id is distinct from vendor_id;
update public.sales set owner_id = vendor_id where owner_id is distinct from vendor_id;
update public.customers set owner_id = vendor_id where owner_id is distinct from vendor_id;
update public.settings set owner_id = vendor_id where owner_id is distinct from vendor_id;

alter table public.sales drop constraint if exists sales_status_check;
alter table public.sales add constraint sales_status_check
  check (status in ('pending', 'paid', 'cancelled', 'perda', 'pago', 'a_receber', 'cancelado'));

alter table public.pairing_codes add column if not exists owner_id uuid;
alter table public.pairing_codes add column if not exists metadata jsonb default '{}'::jsonb;
alter table public.pairing_codes add column if not exists role text;
alter table public.pairing_codes add column if not exists chave_pix text not null default '';
alter table public.pairing_codes add column if not exists created_at timestamptz not null default now();
alter table public.pairing_codes add column if not exists expires_at timestamptz not null default (now() + interval '2 hours');
alter table public.pairing_codes add column if not exists used_at timestamptz;
alter table public.pairing_codes add column if not exists used_by uuid;
alter table public.pairing_codes alter column expires_at set default (now() + interval '2 hours');

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'pairing_codes'
      and column_name = 'metadata' and data_type = 'text'
  ) then
    alter table public.pairing_codes
      alter column metadata type jsonb using (
        case
          when metadata is null or btrim(metadata) = '' then '{}'::jsonb
          else metadata::jsonb
        end
      );
  end if;
exception
  when others then null;
end $$;

do $$
begin
  create unique index if not exists pairing_codes_code_uidx on public.pairing_codes (code);
exception
  when others then null;
end $$;

create table if not exists public.device_sessions (
  device_id uuid primary key,
  owner_id uuid not null,
  role text not null default 'ajudante',
  attendant_name text,
  updated_at timestamptz not null default now()
);

create table if not exists public.vendor_members (
  vendor_id uuid not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('dono', 'gerente', 'ajudante')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (vendor_id, user_id)
);

create index if not exists vendor_members_user_idx on public.vendor_members (user_id);
create index if not exists vendor_members_vendor_idx on public.vendor_members (vendor_id, role);

-- Written only by redeem_pairing_code (security definer). No client grants.
create table if not exists public.pairing_attempts (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  attempted_at timestamptz not null default now(),
  success boolean not null default false
);

create index if not exists pairing_attempts_user_fail_idx
  on public.pairing_attempts (user_id, attempted_at)
  where success = false;

create index if not exists pairing_attempts_fail_time_idx
  on public.pairing_attempts (attempted_at)
  where success = false;

alter table public.pairing_attempts enable row level security;
revoke all on table public.pairing_attempts from public, anon, authenticated;

-- Allowlist of pre-migration vendor_ids. Filled once. Clients get no grants.
create table if not exists public.legacy_vendor_claims (
  vendor_id uuid primary key,
  claimed_by uuid,
  claimed_at timestamptz
);

create unique index if not exists legacy_vendor_claims_one_per_user
  on public.legacy_vendor_claims (claimed_by)
  where claimed_by is not null;

create table if not exists public.legacy_claim_config (
  id integer primary key default 1 check (id = 1),
  claim_deadline timestamptz not null
);

insert into public.legacy_claim_config (id, claim_deadline)
values (1, now() + interval '30 days')
on conflict (id) do nothing;

insert into public.legacy_vendor_claims (vendor_id)
select distinct ids.vendor_id
from (
  select vendor_id from public.products where vendor_id is not null
  union
  select vendor_id from public.sales where vendor_id is not null
  union
  select vendor_id from public.customers where vendor_id is not null
  union
  select vendor_id from public.settings where vendor_id is not null
) ids
where not exists (select 1 from public.legacy_vendor_claims)
  and not exists (select 1 from auth.users u where u.id = ids.vendor_id);

alter table public.legacy_vendor_claims enable row level security;
alter table public.legacy_claim_config enable row level security;

revoke all on table public.legacy_vendor_claims from public, anon, authenticated;
revoke all on table public.legacy_claim_config from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Membership helpers (security definer so RLS does not recurse)
-- ---------------------------------------------------------------------------

create or replace function public.is_vendor_member(p_vendor_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    auth.uid() is not null
    and p_vendor_id is not null
    and (
      p_vendor_id = auth.uid()
      or exists (
        select 1
        from public.vendor_members m
        where m.vendor_id = p_vendor_id
          and m.user_id = auth.uid()
      )
    );
$$;

create or replace function public.vendor_member_role(p_vendor_id uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when p_vendor_id is null or auth.uid() is null then null
    when p_vendor_id = auth.uid() then 'dono'
    else (
      select m.role
      from public.vendor_members m
      where m.vendor_id = p_vendor_id
        and m.user_id = auth.uid()
      limit 1
    )
  end;
$$;

create or replace function public.can_access_vendor(p_vendor_id uuid, p_owner_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_vendor_member(p_vendor_id);
$$;

create or replace function public.helper_can_edit_prices(p_vendor_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.settings s
    where s.allow_helper_edit_prices = true
      and s.vendor_id = p_vendor_id
  );
$$;

-- App always writes owner_id = vendor_id. Force it so WITH CHECK cannot
-- be satisfied via owner_id while vendor_id points at another tenant.
create or replace function public.lanchepix_force_owner_id()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.owner_id := new.vendor_id;
  return new;
end;
$$;

drop trigger if exists products_force_owner_id on public.products;
create trigger products_force_owner_id
  before insert or update on public.products
  for each row execute function public.lanchepix_force_owner_id();

drop trigger if exists sales_force_owner_id on public.sales;
create trigger sales_force_owner_id
  before insert or update on public.sales
  for each row execute function public.lanchepix_force_owner_id();

drop trigger if exists customers_force_owner_id on public.customers;
create trigger customers_force_owner_id
  before insert or update on public.customers
  for each row execute function public.lanchepix_force_owner_id();

drop trigger if exists settings_force_owner_id on public.settings;
create trigger settings_force_owner_id
  before insert or update on public.settings
  for each row execute function public.lanchepix_force_owner_id();

-- Stripe webhook (service_role) and database admin sessions can change plan.
-- Authenticated app users stay on INSERT 'free' / UPDATE OLD.plan.
create or replace function public.lanchepix_settings_lock_plan()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if coalesce(auth.role(), '') = 'service_role'
     or current_user in ('postgres', 'supabase_admin', 'service_role')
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

drop trigger if exists settings_lock_plan on public.settings;
create trigger settings_lock_plan
  before insert or update on public.settings
  for each row execute function public.lanchepix_settings_lock_plan();

-- One-time claim of a pre-migration vendor_id listed in legacy_vendor_claims.
-- Atomic UPDATE ... WHERE claimed_by IS NULL RETURNING is the lock.
-- Unlisted ids always raise 'vendor not listed for legacy claim' before the
-- deadline check, so local-only owners can still adopt auth.uid() after the
-- window closes. Deadline applies only to listed + unclaimed ids. Idempotent
-- re-claim by the same user still succeeds after the deadline.
create or replace function public.claim_legacy_vendor(p_vendor_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  deadline timestamptz;
  claimed_id uuid;
  existing_role text;
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;
  if p_vendor_id is null then
    raise exception 'vendor_id required';
  end if;

  if exists (select 1 from auth.users u where u.id = p_vendor_id) then
    raise exception 'cannot claim auth user id';
  end if;

  select m.role into existing_role
  from public.vendor_members m
  where m.vendor_id = p_vendor_id and m.user_id = uid;

  if existing_role is not null and existing_role <> 'dono' then
    raise exception 'already a member of this vendor';
  end if;

  if existing_role = 'dono' then
    return jsonb_build_object('ok', true, 'vendor_id', p_vendor_id, 'already', true);
  end if;

  if exists (
    select 1 from public.vendor_members
    where vendor_id = p_vendor_id and role = 'dono' and user_id <> uid
  ) then
    raise exception 'vendor already claimed';
  end if;

  if not exists (
    select 1 from public.legacy_vendor_claims where vendor_id = p_vendor_id
  ) then
    raise exception 'vendor not listed for legacy claim';
  end if;

  if exists (
    select 1 from public.legacy_vendor_claims
    where vendor_id = p_vendor_id and claimed_by = uid
  ) then
    insert into public.vendor_members (vendor_id, user_id, role)
    values (p_vendor_id, uid, 'dono')
    on conflict (vendor_id, user_id) do update
      set role = 'dono', updated_at = now();
    return jsonb_build_object('ok', true, 'vendor_id', p_vendor_id, 'already', true);
  end if;

  if exists (
    select 1 from public.legacy_vendor_claims
    where vendor_id = p_vendor_id and claimed_by is not null
  ) then
    raise exception 'vendor already claimed';
  end if;

  select c.claim_deadline into deadline
  from public.legacy_claim_config c
  where c.id = 1;

  if deadline is null or now() > deadline then
    raise exception 'legacy claim window closed';
  end if;

  if exists (
    select 1 from public.legacy_vendor_claims
    where claimed_by = uid and vendor_id <> p_vendor_id
  ) then
    raise exception 'already claimed a vendor';
  end if;

  begin
    update public.legacy_vendor_claims
    set claimed_by = uid,
        claimed_at = now()
    where vendor_id = p_vendor_id
      and claimed_by is null
    returning vendor_id into claimed_id;
  exception
    when unique_violation then
      raise exception 'already claimed a vendor';
  end;

  if claimed_id is null then
    raise exception 'vendor already claimed';
  end if;

  insert into public.vendor_members (vendor_id, user_id, role)
  values (p_vendor_id, uid, 'dono')
  on conflict (vendor_id, user_id) do update
    set role = 'dono', updated_at = now();

  return jsonb_build_object('ok', true, 'vendor_id', p_vendor_id, 'claimed', true);
end;
$$;

-- Pairing: single-use redeem with SELECT ... FOR UPDATE. Failures are
-- returned as jsonb (not RAISE) so pairing_attempts rows commit.
create or replace function public.redeem_pairing_code(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  rec record;
  meta jsonb := '{}'::jsonb;
  assigned_role text;
  pix text;
  owner uuid;
  fail_user int;
  fail_global int;
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;

  p_code := regexp_replace(coalesce(p_code, ''), '\D', '', 'g');
  if length(p_code) <> 6 then
    raise exception 'invalid code';
  end if;

  select count(*) into fail_user
  from public.pairing_attempts
  where user_id = uid
    and success = false
    and attempted_at > now() - interval '15 minutes';

  select count(*) into fail_global
  from public.pairing_attempts
  where success = false
    and attempted_at > now() - interval '15 minutes';

  if fail_user >= 5 or fail_global >= 30 then
    return jsonb_build_object('ok', false, 'error', 'pairing locked');
  end if;

  select * into rec
  from public.pairing_codes
  where code = p_code
  order by (used_at is null) desc, created_at desc nulls last
  limit 1
  for update;

  if not found then
    insert into public.pairing_attempts (user_id, success) values (uid, false);
    return jsonb_build_object('ok', false, 'error', 'code not found');
  end if;

  if rec.used_at is not null then
    insert into public.pairing_attempts (user_id, success) values (uid, false);
    return jsonb_build_object('ok', false, 'error', 'code used');
  end if;

  if rec.expires_at is not null and rec.expires_at < now() then
    insert into public.pairing_attempts (user_id, success) values (uid, false);
    return jsonb_build_object('ok', false, 'error', 'code expired');
  end if;

  owner := rec.owner_id;
  if owner is null then
    insert into public.pairing_attempts (user_id, success) values (uid, false);
    return jsonb_build_object('ok', false, 'error', 'code not found');
  end if;

  if rec.metadata is not null then
    if jsonb_typeof(to_jsonb(rec.metadata)) = 'object' then
      meta := rec.metadata;
    elsif jsonb_typeof(to_jsonb(rec.metadata)) = 'string' then
      begin
        meta := (rec.metadata #>> '{}')::jsonb;
      exception
        when others then meta := '{}'::jsonb;
      end;
    end if;
  end if;

  assigned_role := coalesce(rec.role, meta->>'role', 'ajudante');
  if assigned_role not in ('gerente', 'ajudante') then
    assigned_role := 'ajudante';
  end if;

  pix := coalesce(nullif(rec.chave_pix, ''), meta->>'chave_pix', meta->>'pix_key', '');

  insert into public.vendor_members (vendor_id, user_id, role)
  values (owner, uid, assigned_role)
  on conflict (vendor_id, user_id) do update
    set role = excluded.role,
        updated_at = now();

  update public.pairing_codes
  set used_at = now(),
      used_by = uid
  where id = rec.id
     or (rec.id is null and code = rec.code and used_at is null);

  insert into public.pairing_attempts (user_id, success) values (uid, true);

  return jsonb_build_object(
    'ok', true,
    'code', rec.code,
    'owner_id', owner,
    'role', assigned_role,
    'chave_pix', pix,
    'metadata', meta
  );
end;
$$;

revoke all on function public.is_vendor_member(uuid) from public, anon;
revoke all on function public.vendor_member_role(uuid) from public, anon;
revoke all on function public.can_access_vendor(uuid, uuid) from public, anon;
revoke all on function public.helper_can_edit_prices(uuid) from public, anon;
revoke all on function public.claim_legacy_vendor(uuid) from public, anon;
revoke all on function public.redeem_pairing_code(text) from public, anon;

grant execute on function public.is_vendor_member(uuid) to authenticated;
grant execute on function public.vendor_member_role(uuid) to authenticated;
grant execute on function public.can_access_vendor(uuid, uuid) to authenticated;
grant execute on function public.helper_can_edit_prices(uuid) to authenticated;
grant execute on function public.claim_legacy_vendor(uuid) to authenticated;
grant execute on function public.redeem_pairing_code(text) to authenticated;

-- ---------------------------------------------------------------------------
-- Drop ALL existing policies on tenant tables, then recreate locked ones.
-- Live production has extra permissive policies that are OR'd with the
-- lanchepix_* ones and are NOT in schema.sql. Dropping by name first, then
-- looping pg_policies so nothing with using(true) survives.
--
-- Live-only names (public role, using true):
--   "Open access for customers"
--   "Open access for products"
--   "Open access for sales"
--   "Allow full access"                          (settings)
--   "Allow read access to settings by ownerId"   (settings SELECT)
--   "Allow access to pairing_codes"
--   "Allow store pair creation"                  (store_pairs INSERT)
--   "Allow store pair lookup"                    (store_pairs SELECT true)
-- Plus schema.sql names: lanchepix_*_anon, lanchepix_settings_pix_read
-- ---------------------------------------------------------------------------

drop policy if exists "Open access for customers" on public.customers;
drop policy if exists "lanchepix_customers_anon" on public.customers;
drop policy if exists "Open access for products" on public.products;
drop policy if exists "lanchepix_products_anon" on public.products;
drop policy if exists "Open access for sales" on public.sales;
drop policy if exists "lanchepix_sales_anon" on public.sales;
drop policy if exists "Allow full access" on public.settings;
drop policy if exists "Allow read access to settings by ownerId" on public.settings;
drop policy if exists "lanchepix_settings_anon" on public.settings;
drop policy if exists "lanchepix_settings_pix_read" on public.settings;
drop policy if exists "Allow access to pairing_codes" on public.pairing_codes;
drop policy if exists "lanchepix_pairing_codes_anon" on public.pairing_codes;
drop policy if exists "lanchepix_device_sessions_anon" on public.device_sessions;

do $$
begin
  if to_regclass('public.store_pairs') is not null then
    execute 'drop policy if exists "Allow store pair creation" on public.store_pairs';
    execute 'drop policy if exists "Allow store pair lookup" on public.store_pairs';
  end if;
end $$;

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
alter table public.pairing_attempts enable row level security;
alter table public.device_sessions enable row level security;
alter table public.vendor_members enable row level security;
alter table public.legacy_vendor_claims enable row level security;
alter table public.legacy_claim_config enable row level security;

do $$
begin
  if to_regclass('public.store_pairs') is not null then
    execute 'alter table public.store_pairs enable row level security';
  end if;
end $$;

-- vendor_members
create policy "vendor_members_select" on public.vendor_members
  for select to authenticated
  using (user_id = auth.uid() or public.is_vendor_member(vendor_id));

create policy "vendor_members_insert_self_dono" on public.vendor_members
  for insert to authenticated
  with check (user_id = auth.uid() and vendor_id = auth.uid() and role = 'dono');

create policy "vendor_members_update_dono" on public.vendor_members
  for update to authenticated
  using (public.vendor_member_role(vendor_id) = 'dono')
  with check (public.vendor_member_role(vendor_id) = 'dono');

create policy "vendor_members_delete" on public.vendor_members
  for delete to authenticated
  using (
    user_id = auth.uid()
    or public.vendor_member_role(vendor_id) = 'dono'
  );

-- products / sales / customers / settings: membership is vendor_id only.
-- owner_id is forced equal by lanchepix_force_owner_id().
create policy "products_select_member" on public.products
  for select to authenticated
  using (public.is_vendor_member(vendor_id));

create policy "products_insert_catalog" on public.products
  for insert to authenticated
  with check (public.vendor_member_role(vendor_id) in ('dono', 'gerente'));

create policy "products_update_catalog" on public.products
  for update to authenticated
  using (
    public.vendor_member_role(vendor_id) in ('dono', 'gerente')
    or (
      public.vendor_member_role(vendor_id) = 'ajudante'
      and public.helper_can_edit_prices(vendor_id)
    )
  )
  with check (
    public.vendor_member_role(vendor_id) in ('dono', 'gerente')
    or (
      public.vendor_member_role(vendor_id) = 'ajudante'
      and public.helper_can_edit_prices(vendor_id)
    )
  );

create policy "products_delete_catalog" on public.products
  for delete to authenticated
  using (public.vendor_member_role(vendor_id) in ('dono', 'gerente'));

-- sales
create policy "sales_select_member" on public.sales
  for select to authenticated
  using (public.is_vendor_member(vendor_id));

create policy "sales_insert_member" on public.sales
  for insert to authenticated
  with check (public.is_vendor_member(vendor_id));

create policy "sales_update_member" on public.sales
  for update to authenticated
  using (public.is_vendor_member(vendor_id))
  with check (public.is_vendor_member(vendor_id));

create policy "sales_delete_member" on public.sales
  for delete to authenticated
  using (public.vendor_member_role(vendor_id) in ('dono', 'gerente'));

-- customers
create policy "customers_select_member" on public.customers
  for select to authenticated
  using (public.is_vendor_member(vendor_id));

create policy "customers_insert_member" on public.customers
  for insert to authenticated
  with check (public.is_vendor_member(vendor_id));

create policy "customers_update_member" on public.customers
  for update to authenticated
  using (public.is_vendor_member(vendor_id))
  with check (public.is_vendor_member(vendor_id));

create policy "customers_delete_member" on public.customers
  for delete to authenticated
  using (public.vendor_member_role(vendor_id) in ('dono', 'gerente'));

-- settings (helpers may read Pix key of the vendor they joined; no public read)
create policy "settings_select_member" on public.settings
  for select to authenticated
  using (public.is_vendor_member(vendor_id));

create policy "settings_insert_owner_mgr" on public.settings
  for insert to authenticated
  with check (public.vendor_member_role(vendor_id) in ('dono', 'gerente'));

create policy "settings_update_owner_mgr" on public.settings
  for update to authenticated
  using (public.vendor_member_role(vendor_id) in ('dono', 'gerente'))
  with check (public.vendor_member_role(vendor_id) in ('dono', 'gerente'));

create policy "settings_delete_dono" on public.settings
  for delete to authenticated
  using (public.vendor_member_role(vendor_id) = 'dono');

-- pairing_codes: dono/gerente read; helpers never. Redeem is RPC-only.
-- Only dono may insert/update a gerente code.
create policy "pairing_codes_select_owner_mgr" on public.pairing_codes
  for select to authenticated
  using (public.vendor_member_role(owner_id) in ('dono', 'gerente'));

create policy "pairing_codes_insert_owner_mgr" on public.pairing_codes
  for insert to authenticated
  with check (
    public.vendor_member_role(owner_id) = 'dono'
    or (
      public.vendor_member_role(owner_id) = 'gerente'
      and coalesce(role, 'ajudante') = 'ajudante'
    )
  );

create policy "pairing_codes_update_owner_mgr" on public.pairing_codes
  for update to authenticated
  using (public.vendor_member_role(owner_id) in ('dono', 'gerente'))
  with check (
    public.vendor_member_role(owner_id) = 'dono'
    or (
      public.vendor_member_role(owner_id) = 'gerente'
      and coalesce(role, 'ajudante') = 'ajudante'
    )
  );

create policy "pairing_codes_delete_owner_mgr" on public.pairing_codes
  for delete to authenticated
  using (public.vendor_member_role(owner_id) in ('dono', 'gerente'));

-- device_sessions: write only for a vendor the caller belongs to.
create policy "device_sessions_select_member" on public.device_sessions
  for select to authenticated
  using (public.is_vendor_member(owner_id) or device_id = auth.uid());

create policy "device_sessions_insert_member" on public.device_sessions
  for insert to authenticated
  with check (public.is_vendor_member(owner_id));

create policy "device_sessions_update_member" on public.device_sessions
  for update to authenticated
  using (public.is_vendor_member(owner_id))
  with check (public.is_vendor_member(owner_id));

create policy "device_sessions_delete_member" on public.device_sessions
  for delete to authenticated
  using (public.is_vendor_member(owner_id));

-- store_pairs: unused by the Next.js app (no src/ queries). Live leftover
-- from an earlier pairing experiment (0 rows). Locked anyway so the old
-- "Allow store pair lookup" SELECT using(true) cannot stay open.
do $$
begin
  if to_regclass('public.store_pairs') is null then
    return;
  end if;
  execute $p$
    create policy "store_pairs_select_member" on public.store_pairs
      for select to authenticated
      using (public.is_vendor_member(owner_id))
  $p$;
  execute $p$
    create policy "store_pairs_insert_owner" on public.store_pairs
      for insert to authenticated
      with check (public.vendor_member_role(owner_id) in ('dono', 'gerente'))
  $p$;
  execute $p$
    create policy "store_pairs_delete_owner" on public.store_pairs
      for delete to authenticated
      using (public.vendor_member_role(owner_id) = 'dono')
  $p$;
end $$;

-- ---------------------------------------------------------------------------
-- Grants: authenticated only. Anon keeps no table access.
-- ---------------------------------------------------------------------------

revoke all on table public.products from anon, public;
revoke all on table public.sales from anon, public;
revoke all on table public.customers from anon, public;
revoke all on table public.settings from anon, public;
revoke all on table public.pairing_codes from anon, public;
revoke all on table public.device_sessions from anon, public;
revoke all on table public.vendor_members from anon, public;
revoke all on table public.legacy_vendor_claims from public, anon, authenticated;
revoke all on table public.legacy_claim_config from public, anon, authenticated;
revoke all on table public.pairing_attempts from public, anon, authenticated;

do $$
begin
  if to_regclass('public.store_pairs') is not null then
    execute 'revoke all on table public.store_pairs from anon, public';
    execute 'grant select, insert, update, delete on public.store_pairs to authenticated';
  end if;
end $$;

grant usage on schema public to authenticated;

grant select, insert, update, delete on
  public.products,
  public.sales,
  public.customers,
  public.settings,
  public.pairing_codes,
  public.device_sessions,
  public.vendor_members
to authenticated;

alter default privileges in schema public revoke all on tables from anon, public;

do $$
begin
  alter publication supabase_realtime add table public.sales;
exception
  when duplicate_object then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.products;
exception
  when duplicate_object then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.customers;
exception
  when duplicate_object then null;
end $$;

-- ---------------------------------------------------------------------------
-- Test-run check: fail the script if any policy is still open to anon/public.
-- Manual verification (SQL Editor):
--   select tablename, policyname, roles, qual
--   from pg_policies
--   where schemaname = 'public';
-- No row should have qual = 'true' for anon or public.
-- ---------------------------------------------------------------------------

do $$
declare
  bad text;
begin
  select string_agg(format('%s.%s roles=%s qual=%s', tablename, policyname, roles, qual), '; ')
  into bad
  from pg_policies
  where schemaname = 'public'
    and tablename in (
      'products', 'sales', 'customers', 'settings',
      'pairing_codes', 'device_sessions', 'store_pairs', 'vendor_members',
      'legacy_vendor_claims', 'legacy_claim_config', 'pairing_attempts'
    )
    and (
      coalesce(qual, '') = 'true'
      or coalesce(with_check, '') = 'true'
    )
    and (
      roles = '{public}'
      or '{public}'::name[] && roles
      or '{anon}'::name[] && roles
    );
  if bad is not null then
    raise exception 'Open RLS policies still present: %', bad;
  end if;
end $$;

do $$
declare
  bad text;
begin
  select string_agg(format('%s.%s', tablename, policyname), '; ')
  into bad
  from pg_policies
  where schemaname = 'public'
    and tablename in ('products', 'sales', 'customers', 'settings')
    and (
      coalesce(qual, '') like '%can_access_vendor%'
      or coalesce(with_check, '') like '%can_access_vendor%'
      or coalesce(qual, '') like '%coalesce(owner_id%'
      or coalesce(with_check, '') like '%coalesce(owner_id%'
    );
  if bad is not null then
    raise exception 'Tenant policies still key off owner_id/can_access_vendor: %', bad;
  end if;

  select string_agg(format('%s.%s', tablename, policyname), '; ')
  into bad
  from pg_policies
  where schemaname = 'public'
    and tablename = 'device_sessions'
    and cmd in ('INSERT', 'UPDATE', 'ALL')
    and (
      coalesce(qual, '') like '%device_id = auth.uid()%'
      or coalesce(with_check, '') like '%device_id = auth.uid()%'
    );
  if bad is not null then
    raise exception 'device_sessions write still allows device_id = auth.uid(): %', bad;
  end if;

  select string_agg(format('%s.%s', tablename, policyname), '; ')
  into bad
  from pg_policies
  where schemaname = 'public'
    and tablename = 'pairing_codes'
    and cmd = 'SELECT'
    and coalesce(qual, '') like '%is_vendor_member%';
  if bad is not null then
    raise exception 'pairing_codes SELECT still allows helpers via is_vendor_member: %', bad;
  end if;
end $$;

commit;

-- ---------------------------------------------------------------------------
-- Manual test checklist (SQL Editor, as a second anonymous user):
--   1. claim_legacy_vendor('<already-claimed vendor_id>')
--      → vendor already claimed
--   2. claim_legacy_vendor('<random uuid not in legacy_vendor_claims>')
--      → vendor not listed for legacy claim
--   2b. with claim_deadline = now(): unlisted uuid still → vendor not listed
--       for legacy claim; listed unclaimed uuid → legacy claim window closed
--   3. claim_legacy_vendor(auth.uid())
--      → cannot claim auth user id
-- Cross-tenant writes (user B, A's vendor_id):
--   4. insert products/sales/customers/settings with vendor_id = A
--      (even with owner_id = B) → RLS failure; A's rows unchanged
--   5. update own settings.plan to 'pro'/'equipe' → plan stays OLD.plan
--   6. insert device_sessions with owner_id = A → RLS failure
--   7. Owner A and a paired helper still sync products/sales/customers/settings
-- Pairing:
--   8. Redeem a code twice → second returns code used
--   9. Six wrong 6-digit guesses as one uid → pairing locked
--  10. Helper SELECT pairing_codes → no rows
-- Local Dexie vendor_id on that device must stay unchanged.
-- Full steps: supabase/MANUAL_TEST.md
-- ---------------------------------------------------------------------------
