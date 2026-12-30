-- 001_multi_gym_foundation.sql
-- Additive foundation only. Existing production access policies remain unchanged in this phase.
-- Do NOT onboard a second gym until migration 002 replaces every legacy single-gym policy
-- and the application has gym context on every read/write.

create extension if not exists pgcrypto;
create schema if not exists private;

create table if not exists public.gyms (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  logo_url text,
  brand_color text not null default '#1f3a5f',
  timezone text not null default 'Asia/Kolkata',
  currency_code text not null default 'INR',
  phone text,
  email text,
  address text,
  status text not null default 'trial'
    check (status in ('trial','active','past_due','suspended','cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.gym_memberships (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner','manager','staff','trainer','member')),
  permissions jsonb not null default '{}'::jsonb,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (gym_id,user_id)
);
create index if not exists gym_memberships_user_idx on public.gym_memberships(user_id,gym_id);
create index if not exists gym_memberships_gym_role_idx on public.gym_memberships(gym_id,role) where is_active;

create table if not exists public.platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.saas_plans (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  monthly_price numeric(12,2) not null default 0 check (monthly_price >= 0),
  yearly_price numeric(12,2) not null default 0 check (yearly_price >= 0),
  max_branches integer,
  max_staff integer,
  max_members integer,
  features jsonb not null default '{}'::jsonb,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.gym_subscriptions (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null unique references public.gyms(id) on delete cascade,
  saas_plan_id uuid references public.saas_plans(id) on delete set null,
  status text not null default 'trial'
    check (status in ('trial','active','past_due','suspended','cancelled')),
  billing_cycle text not null default 'monthly'
    check (billing_cycle in ('monthly','yearly')),
  trial_ends_at timestamptz,
  current_period_start timestamptz,
  current_period_end timestamptz,
  external_customer_id text,
  external_subscription_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Create the first tenant from the existing gym settings. This is idempotent.
insert into public.gyms(name,slug,status)
select coalesce(nullif(trim(s.gym_name),''),'7 Days Fitness'),'7days-fitness','active'
from public.settings s where s.id=1
on conflict (slug) do update set name=excluded.name;

-- Add a tenant key to every existing gym-owned table and assign all legacy rows
-- to the first gym. Profiles are user identities and intentionally remain global.
do $$
declare
  t text;
  gym_id_value uuid;
  tenant_tables text[] := array[
    'attendance','biometric_devices','body_measurements','branches','class_bookings',
    'classes','diet_plans','expenses','inventory_items','leads','member_freeze_requests',
    'members','membership_events','notices','notifications','payments','plans',
    'pos_sale_items','pos_sales','progress_photos','salary_payments','settings',
    'staff','staff_attendance','tasks','workout_plans'
  ];
begin
  select id into strict gym_id_value from public.gyms where slug='7days-fitness';
  foreach t in array tenant_tables loop
    execute format('alter table public.%I add column if not exists gym_id uuid',t);
    execute format('update public.%I set gym_id=$1 where gym_id is null',t) using gym_id_value;
    execute format('alter table public.%I alter column gym_id set not null',t);
    if not exists (
      select 1 from pg_constraint
      where conname=t||'_gym_id_fkey' and conrelid=to_regclass('public.'||t)
    ) then
      execute format('alter table public.%I add constraint %I foreign key (gym_id) references public.gyms(id)',t,t||'_gym_id_fkey');
    end if;
    execute format('create index if not exists %I on public.%I(gym_id)',t||'_gym_id_idx',t);
  end loop;
end $$;

-- The legacy settings table used CHECK(id=1). Remove that singleton restriction
-- and provide generated ids so every gym can have its own settings row.
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid='public.settings'::regclass and contype='c'
      and pg_get_constraintdef(oid) ilike '%id = 1%'
  loop
    execute format('alter table public.settings drop constraint %I',c.conname);
  end loop;
end $$;
create sequence if not exists public.settings_id_seq;
select setval('public.settings_id_seq',
  greatest(coalesce((select max(id) from public.settings),0),1),true);
alter table public.settings alter column id set default nextval('public.settings_id_seq');

-- Convert existing account roles into gym-scoped memberships.
insert into public.gym_memberships(gym_id,user_id,role,permissions)
select g.id,p.id,
  case p.role when 'owner' then 'owner' when 'staff' then
    case when lower(coalesce(st.role,''))='manager' then 'manager'
         when lower(coalesce(st.role,''))='trainer' then 'trainer' else 'staff' end
    else 'member' end,
  coalesce(st.permissions,'{}'::jsonb)
from public.profiles p
left join public.staff st on st.user_id=p.id
cross join public.gyms g
where g.slug='7days-fitness'
  and p.role in ('owner','staff')
on conflict (gym_id,user_id) do update set role=excluded.role,permissions=excluded.permissions;

insert into public.gym_memberships(gym_id,user_id,role)
select g.id,m.user_id,'member'
from public.members m
cross join public.gyms g
where g.slug='7days-fitness' and m.user_id is not null
on conflict (gym_id,user_id) do nothing;

insert into public.gym_subscriptions(gym_id,status,current_period_start)
select id,'active',now() from public.gyms where slug='7days-fitness'
on conflict (gym_id) do nothing;

-- A private helper schema prevents tenant authorization helpers from being
-- exposed as public API endpoints.
create or replace function private.is_platform_admin()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.platform_admins pa
    where pa.user_id=(select auth.uid())
  );
$$;

create or replace function private.is_gym_member(p_gym_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.gym_memberships gm
    where gm.gym_id=p_gym_id
      and gm.user_id=(select auth.uid())
      and gm.is_active
  );
$$;

create or replace function private.has_gym_role(p_gym_id uuid,p_roles text[])
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.gym_memberships gm
    where gm.gym_id=p_gym_id
      and gm.user_id=(select auth.uid())
      and gm.is_active
      and gm.role=any(p_roles)
  );
$$;

revoke all on function private.is_platform_admin() from public,anon;
revoke all on function private.is_gym_member(uuid) from public,anon;
revoke all on function private.has_gym_role(uuid,text[]) from public,anon;
grant usage on schema private to authenticated;
grant execute on function private.is_platform_admin() to authenticated;
grant execute on function private.is_gym_member(uuid) to authenticated;
grant execute on function private.has_gym_role(uuid,text[]) to authenticated;

alter table public.gyms enable row level security;
alter table public.gym_memberships enable row level security;
alter table public.platform_admins enable row level security;
alter table public.saas_plans enable row level security;
alter table public.gym_subscriptions enable row level security;

drop policy if exists gyms_read_member_or_platform on public.gyms;
create policy gyms_read_member_or_platform on public.gyms
for select to authenticated
using ((select private.is_platform_admin()) or (select private.is_gym_member(id)));

drop policy if exists gyms_platform_manage on public.gyms;
create policy gyms_platform_manage on public.gyms
for all to authenticated
using ((select private.is_platform_admin()))
with check ((select private.is_platform_admin()));

drop policy if exists gym_memberships_read_self_or_platform on public.gym_memberships;
create policy gym_memberships_read_self_or_platform on public.gym_memberships
for select to authenticated
using (user_id=(select auth.uid()) or (select private.is_platform_admin()));

drop policy if exists gym_memberships_platform_manage on public.gym_memberships;
create policy gym_memberships_platform_manage on public.gym_memberships
for all to authenticated
using ((select private.is_platform_admin()))
with check ((select private.is_platform_admin()));

drop policy if exists platform_admins_self_read on public.platform_admins;
create policy platform_admins_self_read on public.platform_admins
for select to authenticated using (user_id=(select auth.uid()));

drop policy if exists platform_admins_platform_manage on public.platform_admins;
create policy platform_admins_platform_manage on public.platform_admins
for all to authenticated
using ((select private.is_platform_admin()))
with check ((select private.is_platform_admin()));

drop policy if exists saas_plans_read_active on public.saas_plans;
create policy saas_plans_read_active on public.saas_plans
for select to authenticated using (is_active or (select private.is_platform_admin()));

drop policy if exists saas_plans_platform_manage on public.saas_plans;
create policy saas_plans_platform_manage on public.saas_plans
for all to authenticated
using ((select private.is_platform_admin()))
with check ((select private.is_platform_admin()));

drop policy if exists gym_subscriptions_read_owner_or_platform on public.gym_subscriptions;
create policy gym_subscriptions_read_owner_or_platform on public.gym_subscriptions
for select to authenticated
using (
  (select private.is_platform_admin())
  or (select private.has_gym_role(gym_id,array['owner','manager']))
);

drop policy if exists gym_subscriptions_platform_manage on public.gym_subscriptions;
create policy gym_subscriptions_platform_manage on public.gym_subscriptions
for all to authenticated
using ((select private.is_platform_admin()))
with check ((select private.is_platform_admin()));

grant select on public.gyms,public.gym_memberships,public.saas_plans,public.gym_subscriptions to authenticated;
grant select,insert,update,delete on public.gyms,public.gym_memberships,public.platform_admins,
  public.saas_plans,public.gym_subscriptions to authenticated;

-- This migration intentionally does not replace legacy RLS policies on business
-- tables. Until migration 002 is complete, only the original gym may use the app.
-- Migration 002 must remove all single-gym owner/staff policies and install
-- gym_id-aware policies on every tenant table before any second gym is activated.
