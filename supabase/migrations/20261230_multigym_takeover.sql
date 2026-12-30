-- =====================================================================
-- 20261230_multigym_takeover.sql
-- Multi-gym takeover: gym-code login context (JWT app_metadata), gym-scoped
-- accounts, tenant gym_id on every business table, gym-scoped RLS.
--
-- SAFE / IDEMPOTENT: additive only, no data deleted, safe to re-run.
-- Wrapped in one transaction: any failure rolls the whole thing back.
--
-- PREREQUISITES / ORDERING (read before running):
--   * Run AFTER the existing schema.sql / operations migrations that create
--     the business tables. Missing tenant tables are skipped, not created.
--   * 202612300001_multi_gym_foundation.sql: if it has ALREADY run, this file
--     extends its gyms table (adds gym_code). If it has NOT run, do NOT run
--     it after this file -- it would insert a second "7days-fitness" gym row.
--     202612300002_same_gym_foreign_keys.sql (composite same-gym FKs) may be
--     run after this file; it is not required by this file.
--   * Existing rows are backfilled to the default gym 7daysfitness@863
--     (via their member/staff/sale parent where possible, else directly).
--   * Existing profiles (owner/staff/member) are backfilled into
--     gym_accounts for the default gym so current logins keep working with
--     their existing passwords. If two profiles share a username, only the
--     earliest gets an account; fix the other username manually.
--   * NO super admin is created here and no email is hardcoded as owner.
--     Bootstrap one super admin manually, once, e.g.:
--       insert into public.super_admin_accounts(user_id, username)
--       values ('<auth.users.id of the super admin>', '<username>');
--     (That auth user must already exist with a password; gym-login then
--     lets that username into any active gym as super_admin.)
--   * After running: deploy gym-login / gym-admin / account-admin, verify
--     login on a phone, THEN delete the old gym-owner-activate function.
--
-- KNOWN LIMITS (deliberate, see functions README):
--   * Public anon read policies (published plans/classes/trainers/notices,
--     public trainers/settings) are left untouched so the public website
--     keeps working; published rows of every gym are anon-readable and the
--     frontend must filter by gym_id. public_settings still shows id=1.
--   * SECURITY DEFINER RPCs record_pos_sale / attendance_toggle /
--     staff_visible_members / request_member_freeze still resolve records
--     by id without a gym check; they rely on the caller only knowing ids
--     from their own gym. Scope them before onboarding an untrusted gym.
-- =====================================================================

begin;

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- 1. gyms: create or extend (foundation migration used slug; takeover
--    login uses gym_code, e.g. 7daysfitness@863)
-- ---------------------------------------------------------------------
create table if not exists public.gyms (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  gym_code text,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.gyms add column if not exists name text;
alter table public.gyms add column if not exists gym_code text;
alter table public.gyms add column if not exists status text default 'active';
alter table public.gyms add column if not exists created_at timestamptz not null default now();
alter table public.gyms add column if not exists updated_at timestamptz not null default now();

-- Foundation gyms.slug was NOT NULL UNIQUE; new gyms are created by
-- gym-admin with a gym_code and no slug, so slug must become optional.
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema='public' and table_name='gyms' and column_name='slug') then
    execute 'alter table public.gyms alter column slug drop not null';
  end if;
end $$;

-- Status vocabulary (only add our check if no status check exists yet;
-- the foundation check uses the same values).
do $$
begin
  if not exists (select 1 from pg_constraint
                 where conrelid='public.gyms'::regclass and contype='c'
                   and pg_get_constraintdef(oid) ilike '%status%') then
    alter table public.gyms add constraint gyms_status_check
      check (status in ('trial','active','past_due','suspended','cancelled'));
  end if;
end $$;

-- Ensure the default gym exists and carries code 7daysfitness@863.
-- Reuse an existing row (slug match, or the only gym) instead of creating
-- a duplicate tenant for the existing data.
do $$
declare
  v_id uuid;
  v_count integer;
  v_has_slug boolean;
begin
  select id into v_id from public.gyms
   where lower(gym_code) = '7daysfitness@863' limit 1;
  if v_id is null then
    select exists (select 1 from information_schema.columns
                   where table_schema='public' and table_name='gyms'
                     and column_name='slug') into v_has_slug;
    if v_has_slug then
      execute $q$select id from public.gyms
                 where slug in ('7days-fitness','7daysfitness') limit 1$q$
        into v_id;
    end if;
    if v_id is null then
      select count(*) into v_count from public.gyms;
      if v_count = 1 then
        select id into v_id from public.gyms limit 1;
      end if;
    end if;
    if v_id is not null then
      update public.gyms
         set gym_code = '7daysfitness@863',
             status = coalesce(nullif(status,''),'active'),
             name = coalesce(nullif(trim(name),''),'7 Days Fitness')
       where id = v_id;
    else
      insert into public.gyms(name, gym_code, status)
      values ('7 Days Fitness','7daysfitness@863','active')
      returning id into v_id;
    end if;
  end if;
end $$;

update public.gyms set status='active' where status is null or status='';
create unique index if not exists gyms_gym_code_lower_uidx
  on public.gyms(lower(gym_code)) where gym_code is not null;

-- ---------------------------------------------------------------------
-- 2. gym_accounts / super_admin_accounts: create or extend.
--    One auth user may hold accounts in several gyms, so the legacy
--    UNIQUE(user_id) on gym_accounts must go; uniqueness is per gym.
-- ---------------------------------------------------------------------
create table if not exists public.gym_accounts (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  username text not null,
  role text not null check (role in ('owner','staff','member')),
  is_active boolean not null default true,
  must_change_password boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.super_admin_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  username text not null,
  is_active boolean not null default true,
  must_change_password boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.gym_accounts add column if not exists gym_id uuid;
alter table public.gym_accounts add column if not exists user_id uuid;
alter table public.gym_accounts add column if not exists username text;
alter table public.gym_accounts add column if not exists role text;
alter table public.gym_accounts add column if not exists is_active boolean not null default true;
alter table public.gym_accounts add column if not exists must_change_password boolean not null default false;
alter table public.gym_accounts add column if not exists created_at timestamptz not null default now();
alter table public.gym_accounts add column if not exists updated_at timestamptz not null default now();
alter table public.super_admin_accounts add column if not exists user_id uuid;
alter table public.super_admin_accounts add column if not exists username text;
alter table public.super_admin_accounts add column if not exists is_active boolean not null default true;
alter table public.super_admin_accounts add column if not exists must_change_password boolean not null default false;
alter table public.super_admin_accounts add column if not exists created_at timestamptz not null default now();
alter table public.super_admin_accounts add column if not exists updated_at timestamptz not null default now();

-- Drop UNIQUE(user_id) on gym_accounts, whatever it is named (constraint
-- form first, then a bare unique index form). PK and multi-column
-- uniques are left alone.
do $$
declare
  r record;
  v_attnum smallint;
begin
  select attnum into v_attnum from pg_attribute
   where attrelid='public.gym_accounts'::regclass and attname='user_id';
  for r in
    select conname from pg_constraint
     where conrelid='public.gym_accounts'::regclass and contype='u'
       and cardinality(conkey)=1 and conkey[1]=v_attnum
  loop
    execute format('alter table public.gym_accounts drop constraint %I', r.conname);
  end loop;
  for r in
    select i.relname as indexname
      from pg_index x
      join pg_class i on i.oid=x.indexrelid
     where x.indrelid='public.gym_accounts'::regclass
       and x.indisunique and not x.indisprimary and x.indnatts=1
       and x.indkey[0]=v_attnum
       and not exists (select 1 from pg_constraint c where c.conindid=x.indexrelid)
  loop
    execute format('drop index if exists public.%I', r.indexname);
  end loop;
end $$;

-- FKs / role check, added only if our named versions are absent (a
-- pre-existing equivalent under another name coexists harmlessly).
do $$
begin
  if not exists (select 1 from pg_constraint where conname='gym_accounts_gym_id_fkey'
                 and conrelid='public.gym_accounts'::regclass) then
    alter table public.gym_accounts add constraint gym_accounts_gym_id_fkey
      foreign key (gym_id) references public.gyms(id) on delete cascade;
  end if;
  if not exists (select 1 from pg_constraint where conname='gym_accounts_user_id_fkey'
                 and conrelid='public.gym_accounts'::regclass) then
    alter table public.gym_accounts add constraint gym_accounts_user_id_fkey
      foreign key (user_id) references auth.users(id) on delete cascade;
  end if;
  if not exists (select 1 from pg_constraint where conname='gym_accounts_role_check'
                 and conrelid='public.gym_accounts'::regclass) then
    alter table public.gym_accounts add constraint gym_accounts_role_check
      check (role in ('owner','staff','member'));
  end if;
  if not exists (select 1 from pg_constraint where conname='super_admin_accounts_user_id_fkey'
                 and conrelid='public.super_admin_accounts'::regclass) then
    alter table public.super_admin_accounts add constraint super_admin_accounts_user_id_fkey
      foreign key (user_id) references auth.users(id) on delete cascade;
  end if;
end $$;

create unique index if not exists gym_accounts_gym_user_uidx
  on public.gym_accounts(gym_id, user_id);
create unique index if not exists gym_accounts_gym_username_lower_uidx
  on public.gym_accounts(gym_id, lower(username));
create index if not exists gym_accounts_user_idx
  on public.gym_accounts(user_id);
create index if not exists gym_accounts_gym_role_idx
  on public.gym_accounts(gym_id, role) where is_active;
create unique index if not exists super_admin_accounts_username_lower_uidx
  on public.super_admin_accounts(lower(username));
create index if not exists super_admin_accounts_user_idx
  on public.super_admin_accounts(user_id) where is_active;

-- Account tables are service-role only (Edge Functions). No client
-- policies at all; the SECURITY DEFINER helpers below read them.
alter table public.gym_accounts enable row level security;
alter table public.super_admin_accounts enable row level security;
revoke all on public.gym_accounts, public.super_admin_accounts from anon, authenticated;
grant all on public.gym_accounts, public.super_admin_accounts to service_role;

-- ---------------------------------------------------------------------
-- 3. profiles: super_admin role + home gym
-- ---------------------------------------------------------------------
alter table public.profiles add column if not exists gym_id uuid;
alter table public.profiles add column if not exists username text;
alter table public.profiles add column if not exists profile_completed boolean not null default false;

do $$
declare r record;
begin
  for r in
    select conname from pg_constraint
     where conrelid='public.profiles'::regclass and contype='c'
       and pg_get_constraintdef(oid) ilike '%role%'
  loop
    execute format('alter table public.profiles drop constraint %I', r.conname);
  end loop;
  alter table public.profiles add constraint profiles_role_check
    check (role in ('super_admin','owner','staff','member'));
  if not exists (select 1 from pg_constraint where conname='profiles_gym_id_fkey'
                 and conrelid='public.profiles'::regclass) then
    alter table public.profiles add constraint profiles_gym_id_fkey
      foreign key (gym_id) references public.gyms(id) on delete set null;
  end if;
end $$;
create index if not exists profiles_gym_id_idx on public.profiles(gym_id);

-- profiles.username was globally unique; the same username must be usable
-- in different gyms (gym_accounts enforces per-gym uniqueness), so demote
-- this to a plain lookup index.
drop index if exists public.profiles_username_lower_idx;
create index if not exists profiles_username_lower_idx
  on public.profiles(lower(username)) where username is not null;

-- Backfill profile gym: from an existing gym account if any, else the
-- default gym. Super-admin profiles may stay gym-less (null).
update public.profiles p
   set gym_id = (select ga.gym_id from public.gym_accounts ga
                  where ga.user_id=p.id order by ga.created_at limit 1)
 where p.gym_id is null
   and exists (select 1 from public.gym_accounts ga where ga.user_id=p.id);
update public.profiles
   set gym_id = (select id from public.gyms where lower(gym_code)='7daysfitness@863')
 where gym_id is null and role <> 'super_admin';

-- ---------------------------------------------------------------------
-- 4. Tenant tables: gym_id column, backfill, FK, index, NOT NULL
-- ---------------------------------------------------------------------
do $$
declare
  t text;
  v_default uuid;
  tenant_tables text[] := array[
    'members','staff','plans','classes','leads','notices','settings',
    'expenses','inventory_items','pos_sales','pos_sale_items','tasks',
    'notifications','salary_payments','branches','biometric_devices',
    'class_bookings','diet_plans','workout_plans','body_measurements',
    'progress_photos','membership_events','member_freeze_requests',
    'attendance','payments','staff_attendance'
  ];
  member_child_tables text[] := array[
    'payments','attendance','class_bookings','diet_plans','workout_plans',
    'body_measurements','progress_photos','membership_events',
    'member_freeze_requests','notifications'
  ];
  staff_child_tables text[] := array['salary_payments','staff_attendance'];
begin
  select id into strict v_default from public.gyms
   where lower(gym_code)='7daysfitness@863';

  foreach t in array tenant_tables loop
    if to_regclass('public.'||t) is not null then
      execute format('alter table public.%I add column if not exists gym_id uuid', t);
    end if;
  end loop;

  -- Roots first: everything pre-existing belongs to the default gym.
  foreach t in array array['branches','plans','settings','expenses',
                           'inventory_items','notices','staff'] loop
    if to_regclass('public.'||t) is not null then
      execute format('update public.%I set gym_id=$1 where gym_id is null', t)
        using v_default;
    end if;
  end loop;

  -- Members via their branch where set, else default.
  if to_regclass('public.members') is not null then
    if to_regclass('public.branches') is not null then
      update public.members m set gym_id=b.gym_id
        from public.branches b
       where m.gym_id is null and m.branch_id=b.id and b.gym_id is not null;
    end if;
    update public.members set gym_id=v_default where gym_id is null;
  end if;

  -- Staff-linked roots via their staff record where set, else default.
  if to_regclass('public.classes') is not null and to_regclass('public.staff') is not null then
    update public.classes c set gym_id=s.gym_id
      from public.staff s
     where c.gym_id is null and c.trainer_id=s.id and s.gym_id is not null;
  end if;
  foreach t in array array['leads','tasks'] loop
    if to_regclass('public.'||t) is not null and to_regclass('public.staff') is not null then
      execute format(
        'update public.%I x set gym_id=s.gym_id from public.staff s
          where x.gym_id is null and x.assigned_to=s.id and s.gym_id is not null', t);
    end if;
  end loop;
  if to_regclass('public.biometric_devices') is not null
     and to_regclass('public.branches') is not null then
    update public.biometric_devices d set gym_id=b.gym_id
      from public.branches b
     where d.gym_id is null and d.branch_id=b.id and b.gym_id is not null;
  end if;

  -- Children inherit their member's / staff member's gym.
  foreach t in array member_child_tables loop
    if to_regclass('public.'||t) is not null and to_regclass('public.members') is not null then
      execute format(
        'update public.%I x set gym_id=m.gym_id from public.members m
          where x.gym_id is null and x.member_id=m.id and m.gym_id is not null', t);
    end if;
  end loop;
  foreach t in array staff_child_tables loop
    if to_regclass('public.'||t) is not null and to_regclass('public.staff') is not null then
      execute format(
        'update public.%I x set gym_id=s.gym_id from public.staff s
          where x.gym_id is null and x.staff_id=s.id and s.gym_id is not null', t);
    end if;
  end loop;
  if to_regclass('public.pos_sales') is not null and to_regclass('public.members') is not null then
    update public.pos_sales x set gym_id=m.gym_id
      from public.members m
     where x.gym_id is null and x.member_id=m.id and m.gym_id is not null;
  end if;
  -- pos_sales must be settled before its items inherit from it.
  if to_regclass('public.pos_sales') is not null then
    update public.pos_sales set gym_id=v_default where gym_id is null;
  end if;
  if to_regclass('public.pos_sale_items') is not null
     and to_regclass('public.pos_sales') is not null then
    update public.pos_sale_items x set gym_id=s.gym_id
      from public.pos_sales s
     where x.gym_id is null and x.sale_id=s.id and s.gym_id is not null;
  end if;

  -- Anything still unassigned (orphans, null parents) -> default gym.
  foreach t in array tenant_tables loop
    if to_regclass('public.'||t) is not null then
      execute format('update public.%I set gym_id=$1 where gym_id is null', t)
        using v_default;
    end if;
  end loop;

  foreach t in array tenant_tables loop
    if to_regclass('public.'||t) is not null then
      if not exists (select 1 from pg_constraint
                     where conname=t||'_gym_id_fkey'
                       and conrelid=to_regclass('public.'||t)) then
        execute format(
          'alter table public.%I add constraint %I
             foreign key (gym_id) references public.gyms(id)', t, t||'_gym_id_fkey');
      end if;
      execute format('create index if not exists %I on public.%I(gym_id)',
                     t||'_gym_id_idx', t);
      execute format('alter table public.%I alter column gym_id set not null', t);
    end if;
  end loop;
end $$;

-- settings: one row per gym. Drop the legacy singleton CHECK(id=1) and
-- give id a sequence so new gyms can have their own settings row.
do $$
declare r record;
begin
  if to_regclass('public.settings') is not null then
    for r in
      select conname from pg_constraint
       where conrelid='public.settings'::regclass and contype='c'
         and pg_get_constraintdef(oid) ilike '%id = 1%'
    loop
      execute format('alter table public.settings drop constraint %I', r.conname);
    end loop;
  end if;
end $$;
create sequence if not exists public.settings_id_seq;
do $$
begin
  if to_regclass('public.settings') is not null then
    perform setval('public.settings_id_seq',
      greatest(coalesce((select max(id) from public.settings),0),1), true);
    alter table public.settings alter column id set default nextval('public.settings_id_seq');
  end if;
end $$;
-- Fails loudly (and rolls back) if duplicate settings rows per gym exist;
-- merge them manually first rather than silently keeping two.
create unique index if not exists settings_gym_id_uidx
  on public.settings(gym_id);

-- Username uniqueness becomes per-gym on member/staff records too.
drop index if exists public.members_username_lower_idx;
drop index if exists public.staff_username_lower_idx;
create unique index if not exists members_gym_username_lower_uidx
  on public.members(gym_id, lower(username)) where username is not null;
create unique index if not exists staff_gym_username_lower_uidx
  on public.staff(gym_id, lower(username)) where username is not null;

-- Business codes that were globally unique become per-gym unique, so two
-- gyms can use the same SKU / invoice series. Existing data already
-- satisfies the stricter global rule, so this cannot fail on duplicates.
do $$
begin
  if to_regclass('public.inventory_items') is not null then
    alter table public.inventory_items drop constraint if exists inventory_items_sku_key;
    create unique index if not exists inventory_items_gym_sku_uidx
      on public.inventory_items(gym_id, sku) where sku is not null;
  end if;
  if to_regclass('public.pos_sales') is not null then
    alter table public.pos_sales drop constraint if exists pos_sales_invoice_no_key;
    create unique index if not exists pos_sales_gym_invoice_uidx
      on public.pos_sales(gym_id, invoice_no);
  end if;
end $$;
drop index if exists public.payments_receipt_uidx;
create unique index if not exists payments_gym_receipt_uidx
  on public.payments(gym_id, receipt_no) where receipt_no is not null;
drop index if exists public.members_member_code_uidx;
create unique index if not exists members_gym_member_code_uidx
  on public.members(gym_id, member_code) where member_code is not null;
-- qr_token stays globally unique: a scanned token must resolve to one member.

-- staff salary column grants are column-scoped; let clients read gym_id.
grant select(gym_id) on public.staff to authenticated;

-- ---------------------------------------------------------------------
-- 5. Helpers. JWT app_metadata (set by gym-login / switch_gym) carries
--    the current gym + role; the account tables are the authority, so a
--    deactivated account loses access even with an unexpired JWT, and a
--    legacy profile-only "owner" with no gym account is NOT an owner.
-- ---------------------------------------------------------------------
create or replace function public.current_gym_id() returns uuid
language sql stable
as $$
  select case
           when (auth.jwt() -> 'app_metadata' ->> 'gym_id')
                ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
           then (auth.jwt() -> 'app_metadata' ->> 'gym_id')::uuid
         end
$$;

create or replace function public.jwt_role() returns text
language sql stable
as $$
  select nullif(auth.jwt() -> 'app_metadata' ->> 'role','')
$$;

create or replace function public.default_gym_id() returns uuid
language sql stable security definer set search_path=public
as $$
  select id from public.gyms where lower(gym_code)='7daysfitness@863' limit 1
$$;

create or replace function public.is_active_gym(p_gym_id uuid) returns boolean
language sql stable security definer set search_path=public
as $$
  select exists (select 1 from public.gyms g
                  where g.id=p_gym_id and g.status='active')
$$;

create or replace function public.is_super_admin() returns boolean
language sql stable security definer set search_path=public
as $$
  select exists (select 1 from public.super_admin_accounts sa
                  where sa.user_id=auth.uid() and sa.is_active)
$$;

create or replace function public.current_app_role() returns text
language sql stable security definer set search_path=public
as $$
  select coalesce(public.jwt_role(),
                  (select role from public.profiles where id=auth.uid()))
$$;

create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path=public
as $$
  select public.jwt_role() in ('owner','super_admin')
     and (public.is_super_admin()
          or exists (select 1 from public.gym_accounts ga
                      where ga.user_id=auth.uid()
                        and ga.gym_id=public.current_gym_id()
                        and ga.role='owner' and ga.is_active))
$$;

create or replace function public.is_staff_or_owner() returns boolean
language sql stable security definer set search_path=public
as $$
  select public.is_owner()
      or (public.jwt_role()='staff'
          and exists (select 1 from public.gym_accounts ga
                       where ga.user_id=auth.uid()
                         and ga.gym_id=public.current_gym_id()
                         and ga.role='staff' and ga.is_active))
$$;

-- Owner/super always; staff only with an active staff account in the
-- current gym AND the permission enabled on their staff record in that
-- gym. Legacy permission key aliases are preserved.
create or replace function public.staff_permission(p text) returns boolean
language plpgsql stable security definer set search_path=public
as $$
declare
  v_perms jsonb;
begin
  if public.is_owner() then
    return true;
  end if;
  if auth.uid() is null or public.current_gym_id() is null then
    return false;
  end if;
  if not exists (select 1 from public.gym_accounts ga
                  where ga.user_id=auth.uid()
                    and ga.gym_id=public.current_gym_id()
                    and ga.role='staff' and ga.is_active) then
    return false;
  end if;
  select s.permissions into v_perms
    from public.staff s
   where s.user_id=auth.uid() and s.gym_id=public.current_gym_id()
   limit 1;
  if v_perms is null then
    return false;
  end if;
  return coalesce(case p
    when 'members'       then coalesce((v_perms->>'can_manage_members')::boolean,(v_perms->>'members')::boolean,false)
    when 'can_manage_members'    then coalesce((v_perms->>'can_manage_members')::boolean,(v_perms->>'members')::boolean,false)
    when 'leads'         then coalesce((v_perms->>'can_manage_enquiries')::boolean,(v_perms->>'leads')::boolean,false)
    when 'can_manage_enquiries'  then coalesce((v_perms->>'can_manage_enquiries')::boolean,(v_perms->>'leads')::boolean,false)
    when 'payments'      then coalesce((v_perms->>'can_collect_fees')::boolean,(v_perms->>'payments')::boolean,false)
    when 'can_collect_fees'      then coalesce((v_perms->>'can_collect_fees')::boolean,(v_perms->>'payments')::boolean,false)
    when 'attendance'    then coalesce((v_perms->>'can_scan_attendance')::boolean,(v_perms->>'attendance')::boolean,false)
    when 'can_scan_attendance'   then coalesce((v_perms->>'can_scan_attendance')::boolean,(v_perms->>'attendance')::boolean,false)
    when 'plans'         then coalesce((v_perms->>'can_assign_plans')::boolean,(v_perms->>'plans')::boolean,false)
    when 'can_assign_plans'      then coalesce((v_perms->>'can_assign_plans')::boolean,(v_perms->>'plans')::boolean,false)
    when 'pos'           then coalesce((v_perms->>'can_use_pos')::boolean,(v_perms->>'pos')::boolean,false)
    when 'can_use_pos'           then coalesce((v_perms->>'can_use_pos')::boolean,(v_perms->>'pos')::boolean,false)
    when 'reports'       then coalesce((v_perms->>'can_view_financials')::boolean,(v_perms->>'reports')::boolean,false)
    when 'can_view_financials'   then coalesce((v_perms->>'can_view_financials')::boolean,(v_perms->>'reports')::boolean,false)
    else coalesce((v_perms->>p)::boolean,false)
  end, false);
end $$;

create or replace function public.staff_can_any(ps text[]) returns boolean
language sql stable security definer set search_path=public
as $$
  select public.is_owner()
      or exists (select 1 from unnest(coalesce(ps,array[]::text[])) as x(p)
                  where public.staff_permission(x.p))
$$;

create or replace function public.my_member_id() returns uuid
language sql stable security definer set search_path=public
as $$
  select id from public.members
   where user_id=auth.uid() and gym_id=public.current_gym_id()
   limit 1
$$;

create or replace function public.my_staff_id() returns uuid
language sql stable security definer set search_path=public
as $$
  select id from public.staff
   where user_id=auth.uid() and gym_id=public.current_gym_id()
   limit 1
$$;

-- Narrow helpers the anon leads policy / insert trigger need.
revoke all on function public.current_gym_id(), public.jwt_role(),
  public.default_gym_id(), public.is_active_gym(uuid) from public;
grant execute on function public.current_gym_id(), public.jwt_role(),
  public.default_gym_id(), public.is_active_gym(uuid) to anon, authenticated;
revoke all on function public.is_super_admin(), public.current_app_role(),
  public.is_owner(), public.is_staff_or_owner(),
  public.staff_permission(text), public.staff_can_any(text[]),
  public.my_member_id(), public.my_staff_id() from public, anon;
grant execute on function public.is_super_admin(), public.current_app_role(),
  public.is_owner(), public.is_staff_or_owner(),
  public.staff_permission(text), public.staff_can_any(text[]),
  public.my_member_id(), public.my_staff_id() to authenticated;

-- Small gym-scoping fixes for existing definer RPCs (see header for the
-- larger ones deliberately left for a follow-up).
create or replace function public.owner_list_staff()
returns setof public.staff
language sql stable security definer set search_path=public
as $$
  select s.* from public.staff s
   where public.is_owner() and s.gym_id=public.current_gym_id()
   order by s.created_at asc
$$;
revoke all on function public.owner_list_staff() from public, anon;
grant execute on function public.owner_list_staff() to authenticated;

create or replace function public.is_my_assigned_member(p_member_id uuid) returns boolean
language sql stable security definer set search_path=public
as $$
  select exists (select 1 from public.members m
                  where m.id=p_member_id
                    and m.gym_id=public.current_gym_id()
                    and m.trainer_id=public.my_staff_id())
$$;
revoke all on function public.is_my_assigned_member(uuid) from public, anon;
grant execute on function public.is_my_assigned_member(uuid) to authenticated;

create or replace function public.my_staff_salary() returns numeric
language sql stable security definer set search_path=public
as $$
  select case when public.staff_permission('can_view_salary') then s.salary end
    from public.staff s
   where s.user_id=auth.uid() and s.gym_id=public.current_gym_id()
   limit 1
$$;
revoke all on function public.my_staff_salary() from public, anon;
grant execute on function public.my_staff_salary() to authenticated;

-- ---------------------------------------------------------------------
-- 6. Backfill gym_accounts from existing profiles (default gym), so
--    current owner/staff/member logins survive the takeover. Earliest
--    profile wins a duplicated username; others need a manual fix.
-- ---------------------------------------------------------------------
insert into public.gym_accounts(gym_id, user_id, username, role, is_active, must_change_password)
select distinct on (s.gym_id, lower(s.uname))
       s.gym_id, s.id, s.uname, s.role, true, false
  from (select p.id, p.gym_id, p.role, p.created_at,
               coalesce(nullif(trim(p.username),''),
                        nullif(split_part(coalesce(p.email,''),'@',1),'')) as uname
          from public.profiles p
         where p.role in ('owner','staff','member') and p.gym_id is not null) s
 where s.uname is not null and trim(s.uname) <> ''
   and not exists (select 1 from public.gym_accounts ga
                    where ga.gym_id=s.gym_id and lower(ga.username)=lower(s.uname))
   and not exists (select 1 from public.gym_accounts ga
                    where ga.gym_id=s.gym_id and ga.user_id=s.id)
 order by s.gym_id, lower(s.uname), s.created_at
on conflict do nothing;

-- ---------------------------------------------------------------------
-- 7. Insert trigger: stamp gym_id from the JWT when the client did not
--    send one. Only anon leads fall back to the default gym; every other
--    insert without a gym context fails on NOT NULL instead of silently
--    landing in the default gym.
-- ---------------------------------------------------------------------
create or replace function public.set_gym_id() returns trigger
language plpgsql security definer set search_path=public
as $$
begin
  if new.gym_id is null then
    new.gym_id := public.current_gym_id();
  end if;
  if new.gym_id is null and tg_table_name='leads' then
    new.gym_id := public.default_gym_id();
  end if;
  return new;
end $$;

do $$
declare
  t text;
  tenant_tables text[] := array[
    'members','staff','plans','classes','leads','notices','settings',
    'expenses','inventory_items','pos_sales','pos_sale_items','tasks',
    'notifications','salary_payments','branches','biometric_devices',
    'class_bookings','diet_plans','workout_plans','body_measurements',
    'progress_photos','membership_events','member_freeze_requests',
    'attendance','payments','staff_attendance'
  ];
begin
  foreach t in array tenant_tables loop
    if to_regclass('public.'||t) is not null then
      execute format('drop trigger if exists set_gym_id on public.%I', t);
      execute format(
        'create trigger set_gym_id before insert on public.%I
           for each row execute function public.set_gym_id()', t);
      execute format('alter table public.%I enable row level security', t);
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 8. RLS: wrap every existing authenticated policy on tenant tables
--    with gym_id = current_gym_id(). Anon policies are skipped (public
--    reads keep working; anon leads handled explicitly below), as are
--    policies already gym-scoped, so re-running is a no-op here.
-- ---------------------------------------------------------------------
create temp table _takeover_policies on commit drop as
  select * from pg_policies
   where schemaname='public'
     and tablename = any(array[
       'members','staff','plans','classes','leads','notices','settings',
       'expenses','inventory_items','pos_sales','pos_sale_items','tasks',
       'notifications','salary_payments','branches','biometric_devices',
       'class_bookings','diet_plans','workout_plans','body_measurements',
       'progress_photos','membership_events','member_freeze_requests',
       'attendance','payments','staff_attendance']);

do $$
declare
  r record;
  v_roles text;
  v_qual text;
  v_check text;
  v_sql text;
begin
  for r in select * from _takeover_policies loop
    if 'anon' = any(r.roles) then
      continue;  -- public reads / anon leads: handled separately below
    end if;
    if coalesce(r.qual,'') ilike '%current_gym_id%'
       or coalesce(r.with_check,'') ilike '%current_gym_id%' then
      continue;  -- already gym-scoped (re-run)
    end if;

    select string_agg(case when x='public' then 'public'
                           else quote_ident(x) end, ', ')
      into v_roles from unnest(r.roles) as x;

    execute format('drop policy %I on public.%I', r.policyname, r.tablename);

    v_qual  := '(' || coalesce(r.qual,'true') || ') and gym_id = public.current_gym_id()';
    v_check := '(' || coalesce(r.with_check, r.qual, 'true')
               || ') and gym_id = public.current_gym_id()';

    v_sql := format('create policy %I on public.%I as %s for %s to %s',
                    r.policyname, r.tablename,
                    lower(r.permissive), lower(r.cmd), v_roles);
    if r.cmd in ('SELECT','DELETE') then
      v_sql := v_sql || ' using (' || v_qual || ')';
    elsif r.cmd = 'INSERT' then
      v_sql := v_sql || ' with check (' || v_check || ')';
    else  -- UPDATE / ALL
      v_sql := v_sql || ' using (' || v_qual || ') with check (' || v_check || ')';
    end if;
    execute v_sql;
  end loop;

  -- Anon lead submission: keep the existing checks, but the lead must
  -- land in the default gym or another ACTIVE gym (trigger stamps the
  -- default when gym_id is omitted). Authenticated callers on the same
  -- policy stay pinned to their current gym.
  for r in select * from _takeover_policies
            where tablename='leads' and cmd='INSERT' and 'anon' = any(roles) loop
    if coalesce(r.with_check,'') ilike '%is_active_gym%' then
      continue;
    end if;
    select string_agg(case when x='public' then 'public'
                           else quote_ident(x) end, ', ')
      into v_roles from unnest(r.roles) as x;
    execute format('drop policy %I on public.leads', r.policyname);
    v_check := '(' || coalesce(r.with_check, r.qual, 'true') || ') and ('
               || '(auth.uid() is null and (gym_id = public.default_gym_id()'
               || ' or public.is_active_gym(gym_id)))'
               || ' or gym_id = public.current_gym_id())';
    execute format('create policy %I on public.leads as %s for insert to %s with check (%s)',
                   r.policyname, lower(r.permissive), v_roles, v_check);
  end loop;
end $$;

-- If no anon leads policy existed at all, create the standard one.
do $$
begin
  if to_regclass('public.leads') is not null
     and not exists (select 1 from pg_policies
                      where schemaname='public' and tablename='leads'
                        and cmd='INSERT' and 'anon' = any(roles)) then
    create policy leads_public_insert on public.leads
      for insert to anon
      with check (char_length(name) between 1 and 120
                  and char_length(phone) between 5 and 30
                  and (gym_id = public.default_gym_id()
                       or public.is_active_gym(gym_id)));
  end if;
end $$;

-- profiles: owner sees/edits only profiles in the current gym, plus self.
drop policy if exists owner_all on public.profiles;
create policy owner_all on public.profiles
  for all to authenticated
  using (id = auth.uid()
         or (public.is_owner() and gym_id = public.current_gym_id()))
  with check (id = auth.uid()
         or (public.is_owner() and gym_id = public.current_gym_id()));

-- settings: authenticated reads are gym-scoped (public_settings view and
-- the anon public read policy are unchanged; see header).
drop policy if exists settings_read on public.settings;
create policy settings_read on public.settings
  for select to authenticated
  using (gym_id = public.current_gym_id());

-- gyms: a signed-in user can read their current gym; super admin any.
-- (Foundation member/platform policies, if present, remain alongside.)
alter table public.gyms enable row level security;
drop policy if exists gyms_read_current on public.gyms;
create policy gyms_read_current on public.gyms
  for select to authenticated
  using (id = public.current_gym_id() or public.is_super_admin());
grant select on public.gyms to authenticated;

-- ---------------------------------------------------------------------
-- 9. New auth users start as plain members. No hardcoded owner emails,
--    no global email/username linking to member/staff records: accounts
--    are provisioned per gym by account-admin / gym-admin, which set the
--    real role + gym on the profile after creation.
-- ---------------------------------------------------------------------
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path=public
as $$
declare
  nm text;
  uname text;
begin
  nm := coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'),''),
                 nullif(trim(new.raw_user_meta_data->>'name'),''),
                 split_part(coalesce(new.email,''),'@',1));
  uname := nullif(trim(new.raw_user_meta_data->>'username'),'');
  insert into public.profiles(id, email, full_name, username, role, profile_completed)
  values (new.id, new.email, nm, uname, 'member', false)
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Role / gym / username on a profile can only be changed by the gym
-- owner, a super admin, or the service role (Edge Functions). Nobody
-- becomes super_admin through a profile edit.
create or replace function public.protect_profile_role() returns trigger
language plpgsql security definer set search_path=public
as $$
begin
  if coalesce(auth.jwt()->>'role','') = 'service_role' or auth.uid() is null then
    return new;
  end if;
  if new.role = 'super_admin' and old.role <> 'super_admin'
     and not public.is_super_admin() then
    raise exception 'Only a super admin can grant super_admin';
  end if;
  if (new.role is distinct from old.role
      or new.gym_id is distinct from old.gym_id
      or new.username is distinct from old.username)
     and not (public.is_owner() or public.is_super_admin()) then
    raise exception 'Only the gym owner can change role, gym or username';
  end if;
  return new;
end $$;
drop trigger if exists protect_profile_role on public.profiles;
create trigger protect_profile_role
  before update on public.profiles
  for each row execute function public.protect_profile_role();

commit;

-- Manual verification after running (read-only, run separately):
--   select gym_code, name, status from public.gyms;
--   select role, count(*) from public.gym_accounts group by role;
--   select count(*) from public.members where gym_id is null;  -- expect 0
--   select policyname, qual from pg_policies
--    where schemaname='public' and tablename='members';
