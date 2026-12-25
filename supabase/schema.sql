-- 7DaysFitness database setup.
-- Run this whole file once in the gym's Supabase project:
-- SQL Editor -> New query -> paste -> Run.

-- Members ------------------------------------------------------------
create table if not exists public.members (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  phone text not null,
  email text,
  plan text,
  join_date date,
  expiry_date date,
  status text not null default 'Active',
  created_at timestamptz not null default now()
);

-- Staff --------------------------------------------------------------
create table if not exists public.staff (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  phone text not null,
  email text,
  role text,
  salary numeric,
  created_at timestamptz not null default now()
);

-- Membership plans ---------------------------------------------------
create table if not exists public.plans (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  price numeric not null default 0,
  duration integer not null default 30,
  created_at timestamptz not null default now()
);

-- Gym settings (one row only) ---------------------------------------
create table if not exists public.settings (
  id integer primary key default 1 check (id = 1),
  gym_name text not null default '7DaysFitness'
);

insert into public.settings (id, gym_name)
values (1, '7DaysFitness')
on conflict (id) do nothing;

-- Security: only signed-in staff can read or change anything ---------
alter table public.members  enable row level security;
alter table public.staff    enable row level security;
alter table public.plans    enable row level security;
alter table public.settings enable row level security;

drop policy if exists "staff full access" on public.members;
create policy "staff full access" on public.members
  for all to authenticated using (true) with check (true);

drop policy if exists "staff full access" on public.staff;
create policy "staff full access" on public.staff
  for all to authenticated using (true) with check (true);

drop policy if exists "staff full access" on public.plans;
create policy "staff full access" on public.plans
  for all to authenticated using (true) with check (true);

drop policy if exists "staff full access" on public.settings;
create policy "staff full access" on public.settings
  for all to authenticated using (true) with check (true);
