-- 7DaysFitness complete setup / migration (idempotent).
-- Run whole file in Supabase SQL Editor. Safe to re-run.
-- Roles: owner (full), staff (front-desk/trainer, no salary/settings/delete),
-- member (own records only). Public: published plans/classes/trainers/notices,
-- gym contact view, and free-trial lead submission only.

create extension if not exists pgcrypto;

-- Core tables (existing names preserved) ------------------------------
create table if not exists public.members (
  id uuid primary key default gen_random_uuid(), name text not null, phone text not null,
  email text, plan text, join_date date, expiry_date date,
  status text not null default 'Active', created_at timestamptz not null default now());
create table if not exists public.staff (
  id uuid primary key default gen_random_uuid(), name text not null, phone text not null,
  email text, role text, salary numeric, created_at timestamptz not null default now());
create table if not exists public.plans (
  id uuid primary key default gen_random_uuid(), name text not null,
  price numeric not null default 0, duration integer not null default 30,
  created_at timestamptz not null default now());
create table if not exists public.settings (
  id integer primary key default 1 check (id=1), gym_name text not null default '7DaysFitness');
insert into public.settings(id,gym_name) values(1,'7DaysFitness') on conflict(id) do nothing;

alter table public.members add column if not exists user_id uuid unique references auth.users(id) on delete set null;
alter table public.members add column if not exists plan_id uuid references public.plans(id) on delete set null;
alter table public.members add column if not exists trainer_id uuid references public.staff(id) on delete set null;
alter table public.members add column if not exists goal text;
alter table public.members add column if not exists emergency_name text;
alter table public.members add column if not exists emergency_phone text;
alter table public.members add column if not exists notes text;
alter table public.staff add column if not exists user_id uuid unique references auth.users(id) on delete set null;
alter table public.staff add column if not exists is_trainer boolean not null default false;
alter table public.staff add column if not exists specialty text;
alter table public.staff add column if not exists bio text;
alter table public.staff add column if not exists is_public boolean not null default false;
alter table public.staff add column if not exists status text not null default 'Active';
alter table public.plans add column if not exists description text;
alter table public.plans add column if not exists features text;
alter table public.plans add column if not exists is_public boolean not null default true;
alter table public.plans add column if not exists is_active boolean not null default true;
alter table public.settings add column if not exists phone text;
alter table public.settings add column if not exists email text;
alter table public.settings add column if not exists address text;
alter table public.settings add column if not exists hours text;
alter table public.settings add column if not exists whatsapp text;
alter table public.settings add column if not exists instagram text;
alter table public.settings add column if not exists show_management_menu boolean not null default true;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text, full_name text, phone text, photo_url text,
  profile_completed boolean not null default false,
  profile_updated_at timestamptz,
  role text not null default 'member' check(role in ('owner','staff','member')),
  created_at timestamptz not null default now());
alter table public.profiles add column if not exists photo_url text;
alter table public.profiles add column if not exists profile_completed boolean not null default false;
alter table public.profiles add column if not exists profile_updated_at timestamptz;
alter table public.profiles add column if not exists date_of_birth date;
alter table public.profiles add column if not exists gender text;
alter table public.profiles add column if not exists address text;
create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete cascade,
  amount numeric not null check(amount>=0), method text not null default 'Cash',
  paid_on date not null default current_date, period_start date, period_end date,
  note text, recorded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now());
create table if not exists public.attendance (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete cascade,
  checkin_date date not null default current_date,
  checked_in_at timestamptz not null default now(), checked_out_at timestamptz,
  source text not null default 'Front desk',
  recorded_by uuid references auth.users(id) on delete set null,
  unique(member_id,checkin_date));
create table if not exists public.classes (
  id uuid primary key default gen_random_uuid(), name text not null, description text,
  weekday integer not null check(weekday between 0 and 6),
  starts_at time not null, ends_at time,
  trainer_id uuid references public.staff(id) on delete set null,
  capacity integer check(capacity is null or capacity>0),
  is_public boolean not null default true, is_active boolean not null default true,
  created_at timestamptz not null default now());
create table if not exists public.class_bookings (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  member_id uuid not null references public.members(id) on delete cascade,
  booking_date date not null, status text not null default 'Booked',
  created_at timestamptz not null default now(), unique(class_id,member_id,booking_date));
create table if not exists public.leads (
  id uuid primary key default gen_random_uuid(), name text not null, phone text not null,
  email text, interest text, message text, preferred_date date,
  status text not null default 'New', source text not null default 'Website',
  created_at timestamptz not null default now());
-- Enquiry CRM scheduling and ownership fields (safe for existing installations).
alter table public.leads add column if not exists follow_up_date date;
alter table public.leads add column if not exists assigned_to uuid references public.staff(id) on delete set null;

create table if not exists public.notices (
  id uuid primary key default gen_random_uuid(), title text not null, body text not null,
  audience text not null default 'all' check(audience in ('all','owner','staff','member')),
  is_public boolean not null default false, published boolean not null default true,
  created_at timestamptz not null default now());
create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(), title text not null, details text,
  assigned_to uuid references public.staff(id) on delete set null,
  due_date date, status text not null default 'Open',
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now());

-- Role helpers (security definer avoids RLS recursion) -----------------
create or replace function public.current_app_role() returns text
language sql stable security definer set search_path=public as $$
  select role from public.profiles where id=auth.uid() $$;
create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path=public as $$
  select coalesce(public.current_app_role()='owner',false) $$;
create or replace function public.is_staff_or_owner() returns boolean
language sql stable security definer set search_path=public as $$
  select coalesce(public.current_app_role() in ('owner','staff'),false) $$;
create or replace function public.my_member_id() returns uuid
language sql stable security definer set search_path=public as $$
  select id from public.members where user_id=auth.uid() limit 1 $$;
create or replace function public.my_staff_id() returns uuid
language sql stable security definer set search_path=public as $$
  select id from public.staff where user_id=auth.uid() limit 1 $$;

-- New Google sign-in -> basic profile. All non-owner accounts start as members.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path=public as $$
declare nm text; r text := 'member';
begin
  nm := coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'),''),nullif(trim(new.raw_user_meta_data->>'name'),''),split_part(coalesce(new.email,''),'@',1));
  if lower(coalesce(new.email,'')) in ('blac16313@gmail.com','7daysfitnessclub22@gmail.com') then r:='owner'; end if;
  insert into public.profiles(id,email,full_name,role,profile_completed)
    values(new.id,new.email,nm,r,(r='owner'))
    on conflict(id) do update set email=excluded.email,
      full_name=coalesce(public.profiles.full_name,excluded.full_name),
      role=case when lower(coalesce(new.email,'')) in ('blac16313@gmail.com','7daysfitnessclub22@gmail.com') then 'owner' else public.profiles.role end;

  -- Link one existing, unclaimed membership by verified Google email.
  if new.email is not null then
    update public.members m set user_id=new.id
    where m.id=(select m2.id from public.members m2
      where lower(m2.email)=lower(new.email) and m2.user_id is null
      order by m2.created_at,m2.id limit 1)
    and not exists(select 1 from public.members linked where linked.user_id=new.id);
  end if;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Link existing Google users to one matching, unclaimed member record.
with matches as (
  select m.id as member_id,u.id as user_id,
         row_number() over(partition by lower(u.email) order by m.created_at,m.id) as rn
  from public.members m join auth.users u on lower(m.email)=lower(u.email)
  where m.user_id is null
    and not exists(select 1 from public.members linked where linked.user_id=u.id)
)
update public.members m set user_id=x.user_id
from matches x where m.id=x.member_id and x.rn=1;

insert into public.profiles(id,email,full_name,role,profile_completed)
select u.id,u.email,coalesce(nullif(u.raw_user_meta_data->>'full_name',''),nullif(u.raw_user_meta_data->>'name',''),split_part(coalesce(u.email,''),'@',1)),
  case when lower(u.email) in ('blac16313@gmail.com','7daysfitnessclub22@gmail.com') then 'owner' else 'member' end,
  lower(u.email) in ('blac16313@gmail.com','7daysfitnessclub22@gmail.com')
from auth.users u on conflict(id) do nothing;
update public.profiles set role='owner',profile_completed=true
where lower(email) in ('blac16313@gmail.com','7daysfitnessclub22@gmail.com');

-- Nobody except an owner can change a profile role.
create or replace function public.protect_profile_role() returns trigger
language plpgsql security definer set search_path=public as $$
begin
  if new.role is distinct from old.role and not public.is_owner() then
    raise exception 'Only the owner can change roles'; end if;
  return new;
end $$;
drop trigger if exists protect_profile_role on public.profiles;
create trigger protect_profile_role before update on public.profiles
  for each row execute function public.protect_profile_role();

-- Owner-only appointment: update the account role and create/link its staff record atomically.
create or replace function public.owner_appoint_staff(p_user_id uuid)
returns void language plpgsql security definer set search_path=public as $
declare p public.profiles%rowtype;
begin
  if not public.is_owner() then raise exception 'Only an Owner can appoint Staff'; end if;
  select * into p from public.profiles where id=p_user_id for update;
  if not found then raise exception 'Profile not found'; end if;
  if p.role='owner' then raise exception 'Owner accounts cannot be changed to Staff here'; end if;
  if not p.profile_completed then raise exception 'This person must complete their profile first'; end if;
  if nullif(trim(p.phone),'') is null then raise exception 'A phone number is required before appointing Staff'; end if;
  update public.profiles set role='staff' where id=p_user_id;
  select id into sid from public.staff
   where user_id=p_user_id or (lower(email)=lower(p.email) and user_id is null)
   order by case when user_id=p_user_id then 0 else 1 end, created_at
   limit 1 for update;
  if sid is not null then
    update public.staff set name=p.full_name,phone=p.phone,email=p.email,user_id=p_user_id,
      photo_url=coalesce(p.photo_url,photo_url),status='Active' where id=sid;
  else
    insert into public.staff(name,phone,email,user_id,role,photo_url,date_of_birth,address,status,permissions)
      values(p.full_name,p.phone,p.email,p_user_id,'Staff',p.photo_url,p.date_of_birth,p.address,'Active','{}'::jsonb);
  end if;
end $;
revoke all on function public.owner_appoint_staff(uuid) from public,anon;
grant execute on function public.owner_appoint_staff(uuid) to authenticated;
 
-- Revoke Staff access without deleting payroll/attendance history.
create or replace function public.owner_revoke_staff(p_user_id uuid)
returns void language plpgsql security definer set search_path=public as $
begin
  if not public.is_owner() then raise exception 'Only an Owner can remove Staff access'; end if;
  if not exists(select 1 from public.profiles where id=p_user_id and role='staff') then
    raise exception 'This account is not currently Staff';
  end if;
  update public.profiles set role='member' where id=p_user_id;
  update public.staff set status='Inactive',permissions='{}'::jsonb where user_id=p_user_id;
end $;
revoke all on function public.owner_revoke_staff(uuid) from public,anon;
grant execute on function public.owner_revoke_staff(uuid) to authenticated;

-- Member self-service (column-safe) + capacity-checked booking.
create or replace function public.update_my_member_profile(p_name text,p_phone text,p_goal text,p_emergency_name text,p_emergency_phone text)
returns void language plpgsql security definer set search_path=public as $$
begin
  update public.members set name=coalesce(nullif(trim(p_name),''),name),
    phone=coalesce(nullif(trim(p_phone),''),phone),goal=p_goal,
    emergency_name=p_emergency_name,emergency_phone=p_emergency_phone
  where user_id=auth.uid();
  if not found then raise exception 'No member record linked to this login'; end if;
end $$;
create or replace function public.book_class(p_class_id uuid,p_date date)
returns uuid language plpgsql security definer set search_path=public as $$
declare mid uuid:=public.my_member_id(); cap integer; booked integer; bid uuid;
begin
  if mid is null then raise exception 'No member record linked to this login'; end if;
  select capacity into cap from public.classes where id=p_class_id and is_active;
  if not found then raise exception 'Class not found'; end if;
  select count(*) into booked from public.class_bookings
    where class_id=p_class_id and booking_date=p_date and status='Booked';
  if cap is not null and booked>=cap then raise exception 'Class is full'; end if;
  insert into public.class_bookings(class_id,member_id,booking_date)
    values(p_class_id,mid,p_date)
    on conflict(class_id,member_id,booking_date) do update set status='Booked'
    returning id into bid;
  return bid;
end $$;

-- Public-safe views (no salary/phone/email leakage) -------------------
create or replace view public.public_trainers as
  select id,name,specialty,bio,role from public.staff
  where is_trainer and is_public and status='Active';
create or replace view public.staff_directory as
  select id,name,role,specialty,is_trainer,status from public.staff;
create or replace view public.public_settings as
  select gym_name,phone,email,address,hours,whatsapp,instagram,show_management_menu from public.settings where id=1;
create or replace view public.public_plans as
  select id,name,price,duration,description,features from public.plans where is_public and is_active;
create or replace view public.public_classes as
  select c.id,c.name,c.description,c.weekday,c.starts_at,c.ends_at,c.capacity,s.name as trainer_name
  from public.classes c left join public.staff s on s.id=c.trainer_id
  where c.is_public and c.is_active;
create or replace view public.public_notices as
  select id,title,body,created_at from public.notices where published and is_public;

-- RLS ------------------------------------------------------------------
do $$ declare t text; begin
  foreach t in array array['members','staff','plans','settings','profiles','payments',
    'attendance','classes','class_bookings','leads','notices','tasks'] loop
    execute format('alter table public.%I enable row level security',t);
  end loop;
end $$;
-- Remove old blanket policy.
do $$ declare t text; begin
  foreach t in array array['members','staff','plans','settings'] loop
    execute format('drop policy if exists "staff full access" on public.%I',t);
  end loop;
end $$;
-- Owner full access everywhere.
do $$ declare t text; begin
  foreach t in array array['members','staff','plans','settings','profiles','payments',
    'attendance','classes','class_bookings','leads','notices','tasks'] loop
    execute format('drop policy if exists owner_all on public.%I',t);
    execute format('create policy owner_all on public.%I for all to authenticated using(public.is_owner()) with check(public.is_owner())',t);
  end loop;
end $$;
drop policy if exists profile_own_read on public.profiles;
create policy profile_own_read on public.profiles for select to authenticated using(id=auth.uid());
drop policy if exists profile_own_update on public.profiles;
create policy profile_own_update on public.profiles for update to authenticated
  using(id=auth.uid()) with check(id=auth.uid());
drop policy if exists staff_members_read on public.members;
create policy staff_members_read on public.members for select to authenticated using(public.is_staff_or_owner());
drop policy if exists staff_members_write on public.members;
create policy staff_members_write on public.members for insert to authenticated with check(public.is_staff_or_owner());
drop policy if exists staff_members_update on public.members;
create policy staff_members_update on public.members for update to authenticated
  using(public.is_staff_or_owner()) with check(public.is_staff_or_owner());
drop policy if exists member_own_read on public.members;
create policy member_own_read on public.members for select to authenticated using(user_id=auth.uid());
drop policy if exists plans_read on public.plans;
create policy plans_read on public.plans for select to authenticated
  using(public.is_staff_or_owner() or (is_public and is_active));
drop policy if exists settings_read on public.settings;
create policy settings_read on public.settings for select to authenticated using(true);
drop policy if exists payments_staff on public.payments;
create policy payments_staff on public.payments for select to authenticated using(public.is_staff_or_owner());
drop policy if exists payments_staff_insert on public.payments;
create policy payments_staff_insert on public.payments for insert to authenticated with check(public.is_staff_or_owner());
drop policy if exists payments_staff_update on public.payments;
create policy payments_staff_update on public.payments for update to authenticated
  using(public.is_staff_or_owner()) with check(public.is_staff_or_owner());
drop policy if exists payments_member_own on public.payments;
create policy payments_member_own on public.payments for select to authenticated using(member_id=public.my_member_id());
drop policy if exists attendance_staff on public.attendance;
create policy attendance_staff on public.attendance for all to authenticated
  using(public.is_staff_or_owner()) with check(public.is_staff_or_owner());
drop policy if exists attendance_member_own on public.attendance;
create policy attendance_member_own on public.attendance for select to authenticated using(member_id=public.my_member_id());
drop policy if exists attendance_member_checkin on public.attendance;
create policy attendance_member_checkin on public.attendance for insert to authenticated
  with check(member_id=public.my_member_id());
drop policy if exists classes_read on public.classes;
create policy classes_read on public.classes for select to authenticated using(is_active or public.is_staff_or_owner());
drop policy if exists classes_staff_write on public.classes;
create policy classes_staff_write on public.classes for insert to authenticated with check(public.is_staff_or_owner());
drop policy if exists classes_staff_update on public.classes;
create policy classes_staff_update on public.classes for update to authenticated
  using(public.is_staff_or_owner()) with check(public.is_staff_or_owner());
drop policy if exists bookings_staff on public.class_bookings;
create policy bookings_staff on public.class_bookings for all to authenticated
  using(public.is_staff_or_owner()) with check(public.is_staff_or_owner());
drop policy if exists bookings_member_own on public.class_bookings;
create policy bookings_member_own on public.class_bookings for all to authenticated
  using(member_id=public.my_member_id()) with check(member_id=public.my_member_id());
drop policy if exists leads_staff on public.leads;
create policy leads_staff on public.leads for select to authenticated using(public.is_staff_or_owner());
drop policy if exists leads_staff_insert on public.leads;
create policy leads_staff_insert on public.leads for insert to authenticated with check(public.is_staff_or_owner());
drop policy if exists leads_staff_update on public.leads;
create policy leads_staff_update on public.leads for update to authenticated
  using(public.is_staff_or_owner()) with check(public.is_staff_or_owner());
drop policy if exists leads_public_insert on public.leads;
create policy leads_public_insert on public.leads for insert to anon
  with check(char_length(name) between 1 and 120 and char_length(phone) between 5 and 30);
drop policy if exists notices_read on public.notices;
create policy notices_read on public.notices for select to authenticated
  using(published and audience in ('all',public.current_app_role()));
drop policy if exists tasks_staff_read on public.tasks;
create policy tasks_staff_read on public.tasks for select to authenticated
  using(public.is_staff_or_owner());
drop policy if exists tasks_staff_insert on public.tasks;
create policy tasks_staff_insert on public.tasks for insert to authenticated with check(public.is_staff_or_owner());
drop policy if exists tasks_staff_update on public.tasks;
create policy tasks_staff_update on public.tasks for update to authenticated
  using(public.is_staff_or_owner()) with check(public.is_staff_or_owner());

grant select,insert,update,delete on all tables in schema public to authenticated;
grant insert on public.leads to anon;
grant select on public.public_trainers,public.public_settings,public.public_plans,
  public.public_classes,public.public_notices to anon,authenticated;
grant select on public.staff_directory to authenticated;
grant execute on function public.update_my_member_profile(text,text,text,text,text),
  public.book_class(uuid,date) to authenticated;

-- 2026-12-25 expansion: member profile, membership history/freeze,
-- QR attendance, partial payments/receipts/refunds, notifications queue.
alter table public.members add column if not exists member_code text;
alter table public.members add column if not exists qr_token text;
alter table public.members add column if not exists photo_url text;
alter table public.members add column if not exists date_of_birth date;
alter table public.members add column if not exists age integer check(age is null or age between 0 and 120);
alter table public.members add column if not exists gender text;
alter table public.members add column if not exists address text;
alter table public.members add column if not exists start_date date;
alter table public.members add column if not exists freeze_start date;
alter table public.members add column if not exists freeze_end date;
alter table public.members add column if not exists frozen_days integer not null default 0;
update public.members set member_code='7DF-'||to_char(coalesce(join_date,created_at::date),'YYYY')||'-'||upper(substr(replace(id::text,'-',''),1,6)) where member_code is null;
update public.members set qr_token=replace(gen_random_uuid()::text,'-','') where qr_token is null;
update public.members set start_date=coalesce(start_date,join_date) where start_date is null;
create unique index if not exists members_member_code_uidx on public.members(member_code);
create unique index if not exists members_qr_token_uidx on public.members(qr_token);
create index if not exists members_expiry_idx on public.members(expiry_date);
create index if not exists members_status_idx on public.members(status);

alter table public.plans add column if not exists plan_type text not null default 'Custom';
alter table public.payments add column if not exists payment_type text not null default 'Membership fee';
alter table public.payments add column if not exists total_fee numeric check(total_fee is null or total_fee>=0);
alter table public.payments add column if not exists due_amount numeric not null default 0 check(due_amount>=0);
alter table public.payments add column if not exists payment_status text not null default 'Full';
alter table public.payments add column if not exists receipt_no text;
update public.payments set total_fee=amount where total_fee is null;
update public.payments set receipt_no='7DF-R-'||upper(substr(replace(id::text,'-',''),1,8)) where receipt_no is null;
create unique index if not exists payments_receipt_uidx on public.payments(receipt_no);
create index if not exists payments_paid_on_idx on public.payments(paid_on);
create index if not exists payments_due_idx on public.payments(due_amount) where due_amount>0;
create index if not exists attendance_date_idx on public.attendance(checkin_date);
create index if not exists attendance_member_date_idx on public.attendance(member_id,checkin_date desc);

create table if not exists public.membership_events (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete cascade,
  event_type text not null, plan_id uuid references public.plans(id) on delete set null,
  plan_name text, start_date date, expiry_date date, amount numeric,
  note text, created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now());
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  member_id uuid references public.members(id) on delete cascade,
  channel text not null default 'WhatsApp' check(channel in ('WhatsApp','SMS','In-app')),
  notification_type text not null, title text not null, message text not null,
  phone text, status text not null default 'Queued' check(status in ('Queued','Opened','Sent','Failed','Cancelled')),
  scheduled_for date, sent_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now());
create index if not exists membership_events_member_idx on public.membership_events(member_id,created_at desc);
create index if not exists notifications_status_idx on public.notifications(status,scheduled_for);
create index if not exists notifications_member_idx on public.notifications(member_id,created_at desc);

alter table public.membership_events enable row level security;
alter table public.notifications enable row level security;
drop policy if exists owner_all on public.membership_events;
create policy owner_all on public.membership_events for all to authenticated using(public.is_owner()) with check(public.is_owner());
drop policy if exists owner_all on public.notifications;
create policy owner_all on public.notifications for all to authenticated using(public.is_owner()) with check(public.is_owner());
drop policy if exists events_staff_read on public.membership_events;
create policy events_staff_read on public.membership_events for select to authenticated using(public.is_staff_or_owner());
drop policy if exists events_staff_insert on public.membership_events;
create policy events_staff_insert on public.membership_events for insert to authenticated with check(public.is_staff_or_owner());
drop policy if exists events_member_own on public.membership_events;
create policy events_member_own on public.membership_events for select to authenticated using(member_id=public.my_member_id());
drop policy if exists notifications_staff_read on public.notifications;
create policy notifications_staff_read on public.notifications for select to authenticated using(public.is_staff_or_owner());
drop policy if exists notifications_staff_insert on public.notifications;
create policy notifications_staff_insert on public.notifications for insert to authenticated with check(public.is_staff_or_owner());
drop policy if exists notifications_staff_update on public.notifications;
create policy notifications_staff_update on public.notifications for update to authenticated using(public.is_staff_or_owner()) with check(public.is_staff_or_owner());
drop policy if exists notifications_member_own on public.notifications;
create policy notifications_member_own on public.notifications for select to authenticated using(member_id=public.my_member_id());

-- Extended member self-profile (photo/address/dob/gender included).
create or replace function public.update_my_member_profile_v2(
 p_name text,p_phone text,p_goal text,p_emergency_name text,p_emergency_phone text,
 p_photo_url text,p_date_of_birth date,p_age integer,p_gender text,p_address text)
returns void language plpgsql security definer set search_path=public as $$
begin
 update public.members set name=coalesce(nullif(trim(p_name),''),name),
  phone=coalesce(nullif(trim(p_phone),''),phone),goal=p_goal,
  emergency_name=p_emergency_name,emergency_phone=p_emergency_phone,
  photo_url=p_photo_url,date_of_birth=p_date_of_birth,age=p_age,
  gender=p_gender,address=p_address
 where user_id=auth.uid();
 if not found then raise exception 'No member record linked to this login'; end if;
end $$;
grant execute on function public.update_my_member_profile_v2(text,text,text,text,text,text,date,integer,text,text) to authenticated;
grant select,insert,update,delete on public.membership_events,public.notifications to authenticated;

-- 2026-12-25 expansion 2: trainer & staff management.
alter table public.staff add column if not exists photo_url text;
alter table public.staff add column if not exists date_of_birth date;
alter table public.staff add column if not exists joining_date date;
alter table public.staff add column if not exists address text;
alter table public.staff add column if not exists emergency_name text;
alter table public.staff add column if not exists emergency_phone text;
alter table public.staff add column if not exists salary_day integer check(salary_day is null or salary_day between 1 and 31);
alter table public.staff add column if not exists permissions jsonb not null default '{"members":true,"payments":true,"attendance":true,"classes":true,"leads":true,"notices":true,"notifications":true,"reports":false}'::jsonb;
create table if not exists public.staff_attendance (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff(id) on delete cascade,
  attendance_date date not null default current_date,
  checked_in_at timestamptz not null default now(), checked_out_at timestamptz,
  source text not null default 'Manual',
  unique(staff_id,attendance_date));
create table if not exists public.salary_payments (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff(id) on delete cascade,
  amount numeric not null check(amount>=0), salary_month text not null,
  method text not null default 'Bank transfer', paid_on date not null default current_date,
  status text not null default 'Paid', receipt_no text, note text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now());
create index if not exists staff_attendance_date_idx on public.staff_attendance(attendance_date);
create index if not exists salary_payments_month_idx on public.salary_payments(salary_month);
alter table public.staff_attendance enable row level security;
alter table public.salary_payments enable row level security;
drop policy if exists owner_all on public.staff_attendance;
create policy owner_all on public.staff_attendance for all to authenticated using(public.is_owner()) with check(public.is_owner());
drop policy if exists owner_all on public.salary_payments;
create policy owner_all on public.salary_payments for all to authenticated using(public.is_owner()) with check(public.is_owner());
drop policy if exists staff_own_read on public.staff;
create policy staff_own_read on public.staff for select to authenticated using(user_id=auth.uid());
drop policy if exists staff_attendance_staff_read on public.staff_attendance;
create policy staff_attendance_staff_read on public.staff_attendance for select to authenticated using(public.is_staff_or_owner());
drop policy if exists staff_attendance_own_insert on public.staff_attendance;
create policy staff_attendance_own_insert on public.staff_attendance for insert to authenticated
  with check(public.is_owner() or staff_id=public.my_staff_id());
drop policy if exists staff_attendance_own_update on public.staff_attendance;
create policy staff_attendance_own_update on public.staff_attendance for update to authenticated
  using(public.is_owner() or staff_id=public.my_staff_id())
  with check(public.is_owner() or staff_id=public.my_staff_id());
drop policy if exists salary_own_read on public.salary_payments;
create policy salary_own_read on public.salary_payments for select to authenticated using(staff_id=public.my_staff_id());
-- Owner-controlled permissions helper: owner always allowed; staff default allowed
-- unless owner explicitly turned that permission off in staff.permissions.
create or replace function public.staff_permission(p text) returns boolean
language sql stable security definer set search_path=public as $$
  select public.is_owner() or coalesce(
    (select (permissions->>p)::boolean from public.staff where user_id=auth.uid() limit 1), true)
    and public.is_staff_or_owner() $$;
grant execute on function public.staff_permission(text) to authenticated;
grant select,insert,update,delete on public.staff_attendance,public.salary_payments to authenticated;

-- Later-phase schema-ready hooks (NOT yet active in UI; do not claim working):
-- diet/workout plans, body measurements, before/after photos, WhatsApp
-- automation provider, biometric devices, multiple branches.
create table if not exists public.branches (
  id uuid primary key default gen_random_uuid(), name text not null,
  address text, phone text, is_active boolean not null default true,
  created_at timestamptz not null default now());
alter table public.members add column if not exists branch_id uuid references public.branches(id) on delete set null;
alter table public.staff add column if not exists branch_id uuid references public.branches(id) on delete set null;
create table if not exists public.diet_plans (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete cascade,
  trainer_id uuid references public.staff(id) on delete set null,
  title text not null, details text, calories integer,
  starts_on date, ends_on date, created_at timestamptz not null default now());
create table if not exists public.workout_plans (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete cascade,
  trainer_id uuid references public.staff(id) on delete set null,
  title text not null, details text, starts_on date, ends_on date,
  created_at timestamptz not null default now());
create table if not exists public.body_measurements (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete cascade,
  measured_on date not null default current_date,
  weight_kg numeric, height_cm numeric, body_fat_pct numeric,
  chest_cm numeric, waist_cm numeric, arms_cm numeric, notes text,
  created_at timestamptz not null default now());
create table if not exists public.progress_photos (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete cascade,
  photo_url text not null, photo_type text not null default 'Progress'
    check(photo_type in ('Before','After','Progress')),
  taken_on date not null default current_date,
  created_at timestamptz not null default now());
create table if not exists public.biometric_devices (
  id uuid primary key default gen_random_uuid(), name text not null,
  device_type text, branch_id uuid references public.branches(id) on delete set null,
  is_active boolean not null default false, created_at timestamptz not null default now());
alter table public.settings add column if not exists whatsapp_provider text;
alter table public.settings add column if not exists whatsapp_sender_id text;
do $$ declare t text; begin
  foreach t in array array['branches','diet_plans','workout_plans','body_measurements','progress_photos','biometric_devices'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('drop policy if exists owner_all on public.%I',t);
    execute format('create policy owner_all on public.%I for all to authenticated using(public.is_owner()) with check(public.is_owner())',t);
  end loop;
end $$;
drop policy if exists diet_member_own on public.diet_plans;
create policy diet_member_own on public.diet_plans for select to authenticated using(member_id=public.my_member_id() or public.is_staff_or_owner());
drop policy if exists workout_member_own on public.workout_plans;
create policy workout_member_own on public.workout_plans for select to authenticated using(member_id=public.my_member_id() or public.is_staff_or_owner());
drop policy if exists measurements_member_own on public.body_measurements;
create policy measurements_member_own on public.body_measurements for select to authenticated using(member_id=public.my_member_id() or public.is_staff_or_owner());
drop policy if exists photos_member_own on public.progress_photos;
create policy photos_member_own on public.progress_photos for select to authenticated using(member_id=public.my_member_id() or public.is_staff_or_owner());
grant select,insert,update,delete on public.branches,public.diet_plans,public.workout_plans,
  public.body_measurements,public.progress_photos,public.biometric_devices to authenticated;

-- MAKE THE OWNER (run once, replace email):
-- update public.profiles set role='owner' where lower(email)=lower('owner@example.com');

-- =====================================================================
-- 2026-12-25 username logins + granular permissions + half-day salary
-- Username z@7daysfitness maps to Auth email z@7daysfitness.local.
-- Owner creates staff/member logins via Edge Function create-gym-user.
-- =====================================================================
alter table public.profiles add column if not exists username text;
alter table public.members add column if not exists username text;
alter table public.staff add column if not exists username text;
create unique index if not exists profiles_username_lower_idx on public.profiles(lower(username)) where username is not null;
create unique index if not exists members_username_lower_idx on public.members(lower(username)) where username is not null;
create unique index if not exists staff_username_lower_idx on public.staff(lower(username)) where username is not null;
alter table public.staff_attendance add column if not exists day_type text not null default 'Full day'
  check(day_type in ('Full day','Half day','Absent','Leave'));
alter table public.staff_attendance add column if not exists note text;
alter table public.salary_payments add column if not exists gross_amount numeric check(gross_amount is null or gross_amount>=0);
alter table public.salary_payments add column if not exists deduction_amount numeric not null default 0 check(deduction_amount>=0);
alter table public.salary_payments add column if not exists half_days numeric not null default 0 check(half_days>=0);
alter table public.salary_payments add column if not exists absent_days numeric not null default 0 check(absent_days>=0);

-- Strict permission: owner always; staff only if owner explicitly enabled it.
create or replace function public.staff_permission(p text) returns boolean
language sql stable security definer set search_path=public as $$
  select public.is_owner() or coalesce(
    (select (permissions->>p)::boolean from public.staff where user_id=auth.uid() limit 1), false)
$$;
create or replace function public.staff_can_any(ps text[]) returns boolean
language sql stable security definer set search_path=public as $$
  select public.is_owner() or exists(
    select 1 from public.staff s, unnest(ps) p
    where s.user_id=auth.uid() and coalesce((s.permissions->>p)::boolean,false))
$$;

-- Link new Auth users by username/email and store display username.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path=public as $$
declare r text := 'member'; uname text;
begin
  uname := case when lower(new.email) like '%@7daysfitness.local'
    then replace(lower(new.email),'.local','') else lower(new.email) end;
  if exists(select 1 from public.staff where lower(email)=lower(new.email) or lower(username)=uname) then r:='staff';
  elsif exists(select 1 from public.members where lower(email)=lower(new.email) or lower(username)=uname) then r:='member'; end if;
  insert into public.profiles(id,email,username,role) values(new.id,new.email,uname,r)
    on conflict(id) do update set email=excluded.email,username=excluded.username;
  update public.staff set user_id=new.id,username=coalesce(username,uname)
    where (lower(email)=lower(new.email) or lower(username)=uname) and user_id is null;
  update public.members set user_id=new.id,username=coalesce(username,uname)
    where (lower(email)=lower(new.email) or lower(username)=uname) and user_id is null;
  return new;
end $$;

-- Members are view-only: details changed by owner/authorised staff only.
create or replace function public.update_my_member_profile_v2(
  p_name text,p_phone text,p_goal text,p_emergency_name text,p_emergency_phone text,
  p_photo_url text default null,p_date_of_birth date default null,p_age integer default null,
  p_gender text default null,p_address text default null)
returns void language plpgsql security definer set search_path=public as $$
begin raise exception 'Member details are managed by the gym owner/authorised staff'; end $$;

-- Granular staff RLS (replace broad staff policies; owner_all remains).
drop policy if exists staff_members_read on public.members;
create policy staff_members_read on public.members for select to authenticated
  using(public.staff_can_any(array['members','payments','attendance','notifications','reports']));
drop policy if exists staff_members_write on public.members;
create policy staff_members_write on public.members for insert to authenticated
  with check(public.staff_permission('members'));
drop policy if exists staff_members_update on public.members;
create policy staff_members_update on public.members for update to authenticated
  using(public.staff_permission('members')) with check(public.staff_permission('members'));

drop policy if exists payments_staff on public.payments;
create policy payments_staff on public.payments for select to authenticated
  using(public.staff_can_any(array['payments','reports']));
drop policy if exists payments_staff_insert on public.payments;
create policy payments_staff_insert on public.payments for insert to authenticated
  with check(public.staff_permission('payments'));
drop policy if exists payments_staff_update on public.payments;
create policy payments_staff_update on public.payments for update to authenticated
  using(public.staff_permission('payments')) with check(public.staff_permission('payments'));

drop policy if exists attendance_staff on public.attendance;
create policy attendance_staff on public.attendance for all to authenticated
  using(public.staff_permission('attendance')) with check(public.staff_permission('attendance'));

drop policy if exists plans_staff_insert on public.plans;
create policy plans_staff_insert on public.plans for insert to authenticated
  with check(public.staff_permission('plans'));
drop policy if exists plans_staff_update on public.plans;
create policy plans_staff_update on public.plans for update to authenticated
  using(public.staff_permission('plans')) with check(public.staff_permission('plans'));

drop policy if exists classes_staff_write on public.classes;
create policy classes_staff_write on public.classes for insert to authenticated
  with check(public.staff_permission('classes'));
drop policy if exists classes_staff_update on public.classes;
create policy classes_staff_update on public.classes for update to authenticated
  using(public.staff_permission('classes')) with check(public.staff_permission('classes'));

drop policy if exists leads_staff on public.leads;
create policy leads_staff on public.leads for select to authenticated
  using(public.staff_permission('leads'));
drop policy if exists leads_staff_insert on public.leads;
create policy leads_staff_insert on public.leads for insert to authenticated
  with check(public.staff_permission('leads'));
drop policy if exists leads_staff_update on public.leads;
create policy leads_staff_update on public.leads for update to authenticated
  using(public.staff_permission('leads')) with check(public.staff_permission('leads'));

drop policy if exists notices_staff_insert on public.notices;
create policy notices_staff_insert on public.notices for insert to authenticated
  with check(public.staff_permission('notices'));
drop policy if exists notices_staff_update on public.notices;
create policy notices_staff_update on public.notices for update to authenticated
  using(public.staff_permission('notices')) with check(public.staff_permission('notices'));

drop policy if exists notifications_staff_read on public.notifications;
create policy notifications_staff_read on public.notifications for select to authenticated
  using(public.staff_permission('notifications'));
drop policy if exists notifications_staff_insert on public.notifications;
create policy notifications_staff_insert on public.notifications for insert to authenticated
  with check(public.staff_permission('notifications'));
drop policy if exists notifications_staff_update on public.notifications;
create policy notifications_staff_update on public.notifications for update to authenticated
  using(public.staff_permission('notifications')) with check(public.staff_permission('notifications'));

drop policy if exists tasks_staff_read on public.tasks;
create policy tasks_staff_read on public.tasks for select to authenticated
  using(public.is_owner() or assigned_to=public.my_staff_id() or public.staff_permission('tasks'));
drop policy if exists tasks_staff_insert on public.tasks;
create policy tasks_staff_insert on public.tasks for insert to authenticated
  with check(public.staff_permission('tasks'));
drop policy if exists tasks_staff_update on public.tasks;
create policy tasks_staff_update on public.tasks for update to authenticated
  using(public.is_owner() or assigned_to=public.my_staff_id() or public.staff_permission('tasks'))
  with check(public.is_owner() or assigned_to=public.my_staff_id() or public.staff_permission('tasks'));

-- Staff attendance: own record only for staff; owner marks half/absent for anyone.
drop policy if exists staff_attendance_staff_read on public.staff_attendance;
create policy staff_attendance_staff_read on public.staff_attendance for select to authenticated
  using(public.is_owner() or staff_id=public.my_staff_id());
drop policy if exists staff_attendance_own_insert on public.staff_attendance;
create policy staff_attendance_own_insert on public.staff_attendance for insert to authenticated
  with check(staff_id=public.my_staff_id());
drop policy if exists staff_attendance_own_update on public.staff_attendance;
create policy staff_attendance_own_update on public.staff_attendance for update to authenticated
  using(staff_id=public.my_staff_id()) with check(staff_id=public.my_staff_id());
drop policy if exists bookings_staff on public.class_bookings;
create policy bookings_staff on public.class_bookings for all to authenticated
  using(public.staff_permission('classes')) with check(public.staff_permission('classes'));
drop policy if exists events_staff_read on public.membership_events;
create policy events_staff_read on public.membership_events for select to authenticated
  using(public.staff_can_any(array['members','payments','reports']));
drop policy if exists events_staff_insert on public.membership_events;
create policy events_staff_insert on public.membership_events for insert to authenticated
  with check(public.staff_can_any(array['members','payments']));

-- Public website Menu button visibility (owner-controlled).
alter table public.settings add column if not exists show_management_menu boolean not null default true;
update public.settings set show_management_menu=true where show_management_menu is null;
create or replace view public.public_settings as
  select gym_name,phone,email,address,hours,whatsapp,instagram,show_management_menu
  from public.settings where id=1;
grant select on public.public_settings to anon, authenticated;

-- Website Editor (owner, or staff granted permissions.website) ----------
alter table public.plans add column if not exists is_popular boolean not null default false;
alter table public.plans add column if not exists sort_order integer;
alter table public.staff add column if not exists photo_url text;
alter table public.staff add column if not exists website_sort integer;
alter table public.classes add column if not exists image_url text;
alter table public.settings add column if not exists hero_headline text;
alter table public.settings add column if not exists hero_subtext text;
alter table public.settings add column if not exists hero_image_url text;
alter table public.settings add column if not exists trial_heading text;
alter table public.settings add column if not exists trial_text text;
alter table public.settings add column if not exists trial_button_text text;

create or replace view public.public_trainers as
  select id,name,specialty,bio,role,photo_url,website_sort from public.staff
  where is_trainer and is_public and status='Active';
create or replace view public.public_settings as
  select gym_name,phone,email,address,hours,whatsapp,instagram,show_management_menu,
    hero_headline,hero_subtext,hero_image_url,trial_heading,trial_text,trial_button_text
  from public.settings where id=1;
create or replace view public.public_plans as
  select id,name,price,duration,description,features,plan_type,is_popular,sort_order
  from public.plans where is_public and is_active;
create or replace view public.public_classes as
  select c.id,c.name,c.description,c.weekday,c.starts_at,c.ends_at,c.capacity,s.name as trainer_name,c.image_url
  from public.classes c left join public.staff s on s.id=c.trainer_id
  where c.is_public and c.is_active;
grant select on public.public_trainers,public.public_settings,public.public_plans,public.public_classes to anon,authenticated;

-- Website permission can edit public content; member/staff-private data stays locked.
drop policy if exists plans_staff_insert on public.plans;
create policy plans_staff_insert on public.plans for insert to authenticated
  with check(public.staff_can_any(array['plans','website']));
drop policy if exists plans_staff_update on public.plans;
create policy plans_staff_update on public.plans for update to authenticated
  using(public.staff_can_any(array['plans','website'])) with check(public.staff_can_any(array['plans','website']));
drop policy if exists classes_staff_write on public.classes;
create policy classes_staff_write on public.classes for insert to authenticated
  with check(public.staff_can_any(array['classes','website']));
drop policy if exists classes_staff_update on public.classes;
create policy classes_staff_update on public.classes for update to authenticated
  using(public.staff_can_any(array['classes','website'])) with check(public.staff_can_any(array['classes','website']));
drop policy if exists notices_staff_insert on public.notices;
create policy notices_staff_insert on public.notices for insert to authenticated
  with check(public.staff_can_any(array['notices','website']));
drop policy if exists notices_staff_update on public.notices;
create policy notices_staff_update on public.notices for update to authenticated
  using(public.staff_can_any(array['notices','website'])) with check(public.staff_can_any(array['notices','website']));
drop policy if exists settings_website_insert on public.settings;
create policy settings_website_insert on public.settings for insert to authenticated
  with check(public.staff_permission('website'));
drop policy if exists settings_website_update on public.settings;
create policy settings_website_update on public.settings for update to authenticated
  using(public.staff_permission('website')) with check(public.staff_permission('website'));

-- Trainer website profiles via RPC so website staff cannot touch salary/permissions.
create or replace function public.list_website_trainers()
returns table(id uuid,name text,role text,specialty text,bio text,photo_url text,is_public boolean,status text,website_sort integer)
language sql stable security definer set search_path=public as $$
  select id,name,role,specialty,bio,photo_url,is_public,status,website_sort from public.staff
  where is_trainer and public.staff_permission('website')
  order by website_sort nulls last,name $$;
create or replace function public.save_website_trainer(
  p_id uuid,p_name text,p_role text,p_specialty text,p_bio text,p_photo_url text,
  p_is_public boolean,p_status text,p_website_sort integer)
returns uuid language plpgsql security definer set search_path=public as $$
declare v_id uuid;
begin
  if not public.staff_permission('website') then raise exception 'Website permission required'; end if;
  if p_id is null then
    insert into public.staff(name,phone,role,specialty,bio,photo_url,is_trainer,is_public,status,website_sort)
    values(p_name,'',coalesce(nullif(p_role,''),'Trainer'),p_specialty,p_bio,p_photo_url,true,coalesce(p_is_public,true),coalesce(p_status,'Active'),p_website_sort)
    returning id into v_id;
  else
    update public.staff set name=p_name,role=coalesce(nullif(p_role,''),'Trainer'),specialty=p_specialty,
      bio=p_bio,photo_url=p_photo_url,is_trainer=true,is_public=coalesce(p_is_public,true),
      status=coalesce(p_status,'Active'),website_sort=p_website_sort
    where id=p_id returning id into v_id;
    if v_id is null then raise exception 'Trainer not found'; end if;
  end if;
  return v_id;
end $$;
grant execute on function public.list_website_trainers(),
  public.save_website_trainer(uuid,text,text,text,text,text,boolean,text,integer) to authenticated;

-- Public website images bucket: anyone can view, owner/website staff can upload/change.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('website-images','website-images',true,5242880,array['image/jpeg','image/png','image/webp','image/gif'])
on conflict(id) do update set public=true,file_size_limit=5242880,
  allowed_mime_types=array['image/jpeg','image/png','image/webp','image/gif'];
drop policy if exists website_images_public_read on storage.objects;
create policy website_images_public_read on storage.objects for select to anon,authenticated
  using(bucket_id='website-images');
drop policy if exists website_images_insert on storage.objects;
create policy website_images_insert on storage.objects for insert to authenticated
  with check(bucket_id='website-images' and public.staff_permission('website'));
drop policy if exists website_images_update on storage.objects;
create policy website_images_update on storage.objects for update to authenticated
  using(bucket_id='website-images' and public.staff_permission('website'))
  with check(bucket_id='website-images' and public.staff_permission('website'));
drop policy if exists website_images_delete on storage.objects;
create policy website_images_delete on storage.objects for delete to authenticated
  using(bucket_id='website-images' and public.is_owner());


-- 2026-12-27: align dashboard permission keys with server-side RLS.
create or replace function public.staff_permission(p text) returns boolean
language sql stable security definer set search_path=public as $$
  select public.is_owner() or (coalesce((
    select case p
      when 'members' then coalesce((s.permissions->>'can_manage_members')::boolean,(s.permissions->>'members')::boolean,false)
      when 'leads' then coalesce((s.permissions->>'can_manage_enquiries')::boolean,(s.permissions->>'leads')::boolean,false)
      when 'payments' then coalesce((s.permissions->>'can_collect_fees')::boolean,(s.permissions->>'payments')::boolean,false)
      when 'attendance' then coalesce((s.permissions->>'can_scan_attendance')::boolean,(s.permissions->>'attendance')::boolean,false)
      when 'plans' then coalesce((s.permissions->>'can_assign_plans')::boolean,(s.permissions->>'plans')::boolean,false)
      when 'pos' then coalesce((s.permissions->>'can_use_pos')::boolean,(s.permissions->>'pos')::boolean,false)
      when 'reports' then coalesce((s.permissions->>'can_view_financials')::boolean,(s.permissions->>'reports')::boolean,false)
      else coalesce((s.permissions->>p)::boolean,false)
    end from public.staff s where s.user_id=auth.uid() limit 1
  ),false) and public.is_staff_or_owner())
$$;
create or replace function public.staff_can_any(ps text[]) returns boolean
language sql stable security definer set search_path=public as $$
  select public.is_owner() or exists(select 1 from unnest(ps) as x(p) where public.staff_permission(x.p))
$$;

drop policy if exists staff_members_read on public.members;
create policy staff_members_read on public.members for select to authenticated
  using(public.staff_can_any(array['members','payments','attendance','notifications','reports','plans']));

drop policy if exists workout_trainer_write on public.workout_plans;
drop policy if exists diet_trainer_write on public.diet_plans;
drop policy if exists measurements_trainer_write on public.body_measurements;
drop policy if exists workout_staff_read on public.workout_plans;
drop policy if exists workout_staff_insert on public.workout_plans;
drop policy if exists workout_staff_update on public.workout_plans;
drop policy if exists diet_staff_read on public.diet_plans;
drop policy if exists diet_staff_insert on public.diet_plans;
drop policy if exists diet_staff_update on public.diet_plans;
drop policy if exists measurements_staff_read on public.body_measurements;
drop policy if exists measurements_staff_insert on public.body_measurements;
drop policy if exists measurements_staff_update on public.body_measurements;

-- Members see their own plans; trainers with plan permission can read/write only
-- for members assigned to their trainer profile. Owner policies remain unrestricted.
drop policy if exists workout_member_own on public.workout_plans;
drop policy if exists diet_member_own on public.diet_plans;
drop policy if exists measurements_member_own on public.body_measurements;
create policy workout_member_own on public.workout_plans for select to authenticated using(member_id=public.my_member_id());
create policy workout_staff_read on public.workout_plans for select to authenticated
 using(public.staff_permission('plans') and exists(select 1 from public.members m where m.id=member_id and m.trainer_id=public.my_staff_id()));
create policy workout_staff_insert on public.workout_plans for insert to authenticated
 with check(public.staff_permission('plans') and trainer_id=public.my_staff_id()
 and exists(select 1 from public.members m where m.id=member_id and m.trainer_id=public.my_staff_id()));
create policy workout_staff_update on public.workout_plans for update to authenticated
 using(public.staff_permission('plans') and trainer_id=public.my_staff_id()
 and exists(select 1 from public.members m where m.id=member_id and m.trainer_id=public.my_staff_id()))
 with check(public.staff_permission('plans') and trainer_id=public.my_staff_id()
 and exists(select 1 from public.members m where m.id=member_id and m.trainer_id=public.my_staff_id()));

create policy diet_member_own on public.diet_plans for select to authenticated using(member_id=public.my_member_id());
create policy diet_staff_read on public.diet_plans for select to authenticated
 using(public.staff_permission('plans') and exists(select 1 from public.members m where m.id=member_id and m.trainer_id=public.my_staff_id()));
create policy diet_staff_insert on public.diet_plans for insert to authenticated
 with check(public.staff_permission('plans') and trainer_id=public.my_staff_id()
 and exists(select 1 from public.members m where m.id=member_id and m.trainer_id=public.my_staff_id()));
create policy diet_staff_update on public.diet_plans for update to authenticated
 using(public.staff_permission('plans') and trainer_id=public.my_staff_id()
 and exists(select 1 from public.members m where m.id=member_id and m.trainer_id=public.my_staff_id()))
 with check(public.staff_permission('plans') and trainer_id=public.my_staff_id()
 and exists(select 1 from public.members m where m.id=member_id and m.trainer_id=public.my_staff_id()));

create policy measurements_member_own on public.body_measurements for select to authenticated using(member_id=public.my_member_id());
create policy measurements_staff_read on public.body_measurements for select to authenticated
 using(public.staff_permission('plans') and exists(select 1 from public.members m where m.id=member_id and m.trainer_id=public.my_staff_id()));
create policy measurements_staff_insert on public.body_measurements for insert to authenticated
 with check(public.staff_permission('plans') and exists(select 1 from public.members m where m.id=member_id and m.trainer_id=public.my_staff_id()));
create policy measurements_staff_update on public.body_measurements for update to authenticated
 using(public.staff_permission('plans') and exists(select 1 from public.members m where m.id=member_id and m.trainer_id=public.my_staff_id()))
 with check(public.staff_permission('plans') and exists(select 1 from public.members m where m.id=member_id and m.trainer_id=public.my_staff_id()));

drop policy if exists salary_own_read on public.salary_payments;
create policy salary_own_read on public.salary_payments for select to authenticated
 using(staff_id=public.my_staff_id() and public.staff_permission('can_view_salary'));


-- 2026-12-27: public-view hardening.
-- Public pages use invoker rights and narrowly scoped column grants + RLS.
create or replace view public.public_trainers with (security_invoker=true) as
 select id,name,specialty,bio,role,photo_url,website_sort
 from public.staff where is_trainer and is_public and status='Active';
create or replace view public.public_classes with (security_invoker=true) as
 select c.id,c.name,c.description,c.weekday,c.starts_at,c.ends_at,c.capacity,
        s.name as trainer_name,c.image_url
 from public.classes c left join public.staff s on s.id=c.trainer_id
 where c.is_public and c.is_active;
create or replace view public.public_notices with (security_invoker=true) as
 select id,title,body,created_at from public.notices where published and is_public;
create or replace view public.public_plans with (security_invoker=true) as
 select id,name,price,duration,description,features,plan_type,is_popular,sort_order
 from public.plans where is_public and is_active;
create or replace view public.public_settings with (security_invoker=true) as
 select gym_name,phone,email,address,hours,whatsapp,instagram,show_management_menu,
        hero_headline,hero_subtext,hero_image_url,trial_heading,trial_text,trial_button_text
 from public.settings where id=1;
create or replace view public.staff_directory with (security_invoker=true) as
 select id,name,role,specialty,is_trainer,status from public.staff;
create or replace view public.staff_self with (security_invoker=true) as
 select id,name,phone,email,role,is_trainer,specialty,bio,is_public,status,photo_url,
        date_of_birth,joining_date,address,emergency_name,emergency_phone,
        case when public.staff_permission('can_view_salary') then salary else null end as salary,
        salary_day,permissions,branch_id,username,website_sort,user_id,created_at
 from public.staff where user_id=auth.uid();

revoke all on public.public_trainers,public.public_classes,public.public_notices,
 public.public_plans,public.public_settings,public.staff_directory,public.staff_self from anon,authenticated;
grant select on public.public_trainers,public.public_classes,public.public_notices,
 public.public_plans,public.public_settings to anon,authenticated;
grant select on public.staff_directory,public.staff_self to authenticated;

revoke all on public.staff from anon;
grant select(id,name,specialty,bio,role,photo_url,website_sort,is_trainer,is_public,status)
 on public.staff to anon;
revoke all on public.classes,public.notices,public.plans,public.settings from anon;
grant select(id,name,description,weekday,starts_at,ends_at,capacity,trainer_id,image_url,is_public,is_active)
 on public.classes to anon;
grant select(id,title,body,created_at,published,is_public)
 on public.notices to anon;
grant select(id,name,price,duration,description,features,plan_type,is_popular,sort_order,is_public,is_active)
 on public.plans to anon;
grant select(id,gym_name,phone,email,address,hours,whatsapp,instagram,show_management_menu,
 hero_headline,hero_subtext,hero_image_url,trial_heading,trial_text,trial_button_text)
 on public.settings to anon;

drop policy if exists public_trainers_read on public.staff;
create policy public_trainers_read on public.staff for select to anon,authenticated
 using(is_trainer and is_public and status='Active');
drop policy if exists public_classes_read on public.classes;
create policy public_classes_read on public.classes for select to anon,authenticated
 using(is_public and is_active);
drop policy if exists public_notices_read on public.notices;
create policy public_notices_read on public.notices for select to anon,authenticated
 using(published and is_public);
drop policy if exists public_plans_read on public.plans;
create policy public_plans_read on public.plans for select to anon,authenticated
 using(is_public and is_active);
drop policy if exists public_settings_read on public.settings;
create policy public_settings_read on public.settings for select to anon,authenticated
 using(id=1);


-- 2026-12-27: secure phone/PIN login credentials (PIN hashes only; no plaintext PIN storage).
create table if not exists public.gym_pin_credentials (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null unique references auth.users(id) on delete cascade,
 phone text not null unique check(phone ~ '^[0-9]{10}$'),
 pin_hash text not null,
 pin_salt text not null,
 failed_attempts integer not null default 0 check(failed_attempts>=0),
 locked_until timestamptz,
 updated_at timestamptz not null default now()
);
alter table public.gym_pin_credentials enable row level security;
revoke all on public.gym_pin_credentials from anon,authenticated;
grant all on public.gym_pin_credentials to service_role;


-- Google OAuth is reserved for the two gym-owner accounts.
-- Staff/member Auth users are created only after an existing gym record is linked
-- to a phone-based PIN login by the server function.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path=public as $$
declare
  uname text;
  resolved_role text;
  nm text;
begin
  if lower(coalesce(new.email,'')) in ('blac16313@gmail.com','7daysfitnessclub22@gmail.com') then
    resolved_role := 'owner';
  elsif lower(coalesce(new.email,'')) like '%@7daysfitness.local' then
    uname := replace(lower(new.email),'.local','');
    if exists(select 1 from public.staff where user_id is null and
      (lower(coalesce(email,''))=lower(new.email) or lower(coalesce(username,''))=uname)) then
      resolved_role := 'staff';
    elsif exists(select 1 from public.members where user_id is null and
      (lower(coalesce(email,''))=lower(new.email) or lower(coalesce(username,''))=uname)) then
      resolved_role := 'member';
    else
      raise exception 'Gym login must be provisioned by the owner or authorised staff.';
    end if;
  else
    raise exception 'Google sign-in is reserved for gym owners. Staff and members must use phone and PIN.';
  end if;

  nm := coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'),''),nullif(trim(new.raw_user_meta_data->>'name'),''),split_part(coalesce(new.email,''),'@',1));
  insert into public.profiles(id,email,full_name,role,profile_completed)
    values(new.id,new.email,nm,resolved_role,resolved_role='owner')
    on conflict(id) do update set email=excluded.email,
      full_name=coalesce(public.profiles.full_name,excluded.full_name),
      role=excluded.role;

  if resolved_role='staff' then
    update public.staff set user_id=new.id where user_id is null
      and (lower(coalesce(email,''))=lower(new.email) or lower(coalesce(username,''))=uname);
  elsif resolved_role='member' then
    update public.members set user_id=new.id where user_id is null
      and (lower(coalesce(email,''))=lower(new.email) or lower(coalesce(username,''))=uname);
  end if;
  return new;
end $$;


-- 2026-12-27: complete schema for expenses, inventory and counter POS.
create table if not exists public.expenses (
 id uuid primary key default gen_random_uuid(),
 category text not null,
 description text,
 vendor text,
 amount numeric not null check(amount>0),
 payment_method text not null default 'Cash',
 expense_date date not null default current_date,
 receipt_url text,
 notes text,
 created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now()
);
create table if not exists public.inventory_items (
 id uuid primary key default gen_random_uuid(),
 name text not null,
 sku text unique,
 category text not null default 'Supplements',
 purchase_price numeric not null default 0 check(purchase_price>=0),
 selling_price numeric not null check(selling_price>=0),
 stock_qty integer not null default 0 check(stock_qty>=0),
 low_stock_at integer not null default 5 check(low_stock_at>=0),
 is_active boolean not null default true,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create table if not exists public.pos_sales (
 id uuid primary key default gen_random_uuid(),
 invoice_no text not null unique,
 member_id uuid references public.members(id) on delete set null,
 sold_by uuid references auth.users(id) on delete set null,
 subtotal numeric not null check(subtotal>=0),
 discount numeric not null default 0 check(discount>=0),
 total numeric not null check(total>=0),
 payment_method text not null default 'Cash',
 created_at timestamptz not null default now()
);
create table if not exists public.pos_sale_items (
 id uuid primary key default gen_random_uuid(),
 sale_id uuid not null references public.pos_sales(id) on delete cascade,
 inventory_item_id uuid references public.inventory_items(id) on delete set null,
 item_name text not null,
 quantity integer not null check(quantity>0),
 unit_price numeric not null check(unit_price>=0),
 line_total numeric not null check(line_total>=0)
);
create index if not exists expenses_date_idx on public.expenses(expense_date);
create index if not exists inventory_active_name_idx on public.inventory_items(is_active,name);
create index if not exists pos_sales_created_idx on public.pos_sales(created_at desc);
create index if not exists pos_sales_sold_by_idx on public.pos_sales(sold_by,created_at desc);
create index if not exists pos_sale_items_sale_idx on public.pos_sale_items(sale_id);

alter table public.expenses enable row level security;
alter table public.inventory_items enable row level security;
alter table public.pos_sales enable row level security;
alter table public.pos_sale_items enable row level security;
drop policy if exists expenses_owner_all on public.expenses;
create policy expenses_owner_all on public.expenses for all to authenticated
 using(public.is_owner()) with check(public.is_owner());
drop policy if exists expenses_finance_read on public.expenses;
create policy expenses_finance_read on public.expenses for select to authenticated
 using(public.staff_permission('can_view_financials'));
drop policy if exists inventory_owner_all on public.inventory_items;
create policy inventory_owner_all on public.inventory_items for all to authenticated
 using(public.is_owner()) with check(public.is_owner());
drop policy if exists inventory_pos_read on public.inventory_items;
create policy inventory_pos_read on public.inventory_items for select to authenticated
 using(public.staff_permission('can_use_pos') and is_active);
drop policy if exists pos_sales_owner_all on public.pos_sales;
create policy pos_sales_owner_all on public.pos_sales for all to authenticated
 using(public.is_owner()) with check(public.is_owner());
drop policy if exists pos_sales_staff_read on public.pos_sales;
create policy pos_sales_staff_read on public.pos_sales for select to authenticated
 using(public.staff_permission('can_use_pos') and sold_by=auth.uid());
drop policy if exists pos_items_owner_all on public.pos_sale_items;
create policy pos_items_owner_all on public.pos_sale_items for all to authenticated
 using(public.is_owner()) with check(public.is_owner());
drop policy if exists pos_items_staff_read on public.pos_sale_items;
create policy pos_items_staff_read on public.pos_sale_items for select to authenticated
 using(public.staff_permission('can_use_pos') and exists(
   select 1 from public.pos_sales s where s.id=pos_sale_items.sale_id and s.sold_by=auth.uid()
 ));
grant select,insert,update,delete on public.expenses,public.inventory_items,
 public.pos_sales,public.pos_sale_items to authenticated;

-- Server-side POS checkout: aggregate duplicate SKU lines, lock stock, validate,
-- write the invoice and decrement inventory in one transaction.
create or replace function public.record_pos_sale(
 p_items jsonb,p_payment_method text default 'Cash',
 p_member_id uuid default null,p_discount numeric default 0
) returns jsonb language plpgsql security definer set search_path=public as $$
declare
 v_line record;
 v_item public.inventory_items%rowtype;
 v_subtotal numeric:=0;
 v_sale_id uuid;
 v_invoice text;
 v_discount numeric:=coalesce(p_discount,0);
begin
 if auth.uid() is null or not public.staff_permission('can_use_pos') then
  raise exception 'Store POS permission required';
 end if;
 if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items)=0 then
  raise exception 'Add at least one product to the bill';
 end if;
 if v_discount<0 then raise exception 'Discount cannot be negative'; end if;
 if p_payment_method not in ('Cash','UPI','Card','Online','Bank transfer') then
  raise exception 'Invalid payment method';
 end if;
 if p_member_id is not null then
  if not public.is_owner() and not public.staff_permission('can_manage_members') then
   raise exception 'Members permission required to attach a member to this bill';
  end if;
  if not exists(select 1 from public.members where id=p_member_id) then
   raise exception 'Member not found';
  end if;
 end if;

 for v_line in
  select (x.value->>'item_id')::uuid as item_id,
         sum((x.value->>'quantity')::integer)::integer as qty
  from jsonb_array_elements(p_items) as x(value)
  group by (x.value->>'item_id')::uuid
 loop
  if v_line.qty<=0 then raise exception 'Product quantity must be at least one'; end if;
  select * into v_item from public.inventory_items
   where id=v_line.item_id and is_active for update;
  if not found then raise exception 'A selected product is unavailable'; end if;
  if v_item.stock_qty<v_line.qty then
   raise exception 'Insufficient stock for % (available %)',v_item.name,v_item.stock_qty;
  end if;
  v_subtotal:=v_subtotal+(v_item.selling_price*v_line.qty);
 end loop;
 if v_discount>v_subtotal then raise exception 'Discount cannot exceed subtotal'; end if;

 v_invoice:='7DF-POS-'||to_char(now(),'YYMMDD')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,6));
 insert into public.pos_sales(invoice_no,member_id,sold_by,subtotal,discount,total,payment_method)
  values(v_invoice,p_member_id,auth.uid(),v_subtotal,v_discount,v_subtotal-v_discount,p_payment_method)
  returning id into v_sale_id;

 for v_line in
  select (x.value->>'item_id')::uuid as item_id,
         sum((x.value->>'quantity')::integer)::integer as qty
  from jsonb_array_elements(p_items) as x(value)
  group by (x.value->>'item_id')::uuid
 loop
  select * into v_item from public.inventory_items where id=v_line.item_id for update;
  update public.inventory_items set stock_qty=stock_qty-v_line.qty,updated_at=now() where id=v_item.id;
  insert into public.pos_sale_items(sale_id,inventory_item_id,item_name,quantity,unit_price,line_total)
   values(v_sale_id,v_item.id,v_item.name,v_line.qty,v_item.selling_price,v_item.selling_price*v_line.qty);
 end loop;
 return jsonb_build_object('sale_id',v_sale_id,'invoice_no',v_invoice,'subtotal',v_subtotal,
  'discount',v_discount,'total',v_subtotal-v_discount,'payment_method',p_payment_method);
end $$;
revoke all on function public.record_pos_sale(jsonb,text,uuid,numeric) from public,anon;
grant execute on function public.record_pos_sale(jsonb,text,uuid,numeric) to authenticated;


-- Salary is not directly selectable from the staff table. The self view exposes
-- no salary column value; a permission-checked RPC returns only the caller's own salary.
create or replace view public.staff_self with (security_invoker=true) as
 select id,name,phone,email,role,is_trainer,specialty,bio,is_public,status,photo_url,
        date_of_birth,joining_date,address,emergency_name,emergency_phone,
        null::numeric as salary,salary_day,permissions,branch_id,username,
        website_sort,user_id,created_at
 from public.staff where user_id=auth.uid();

revoke select on public.staff from authenticated;
grant select(id,name,phone,email,role,is_trainer,specialty,bio,is_public,status,photo_url,
 date_of_birth,joining_date,address,emergency_name,emergency_phone,salary_day,permissions,
 branch_id,username,website_sort,user_id,created_at) on public.staff to authenticated;

create or replace function public.my_staff_salary() returns numeric
language sql stable security definer set search_path=public as $$
 select case when public.staff_permission('can_view_salary') then s.salary else null end
 from public.staff s where s.user_id=auth.uid() limit 1
$$;
revoke all on function public.my_staff_salary() from public,anon;
grant execute on function public.my_staff_salary() to authenticated;


-- 2026-12-27: enforce staff permissions in RLS, not only in navigation.
drop policy if exists staff_members_read on public.members;
create policy staff_members_read on public.members for select to authenticated
 using(public.staff_permission('members'));
drop policy if exists staff_members_write on public.members;
create policy staff_members_write on public.members for insert to authenticated
 with check(public.staff_permission('members'));
drop policy if exists staff_members_update on public.members;
create policy staff_members_update on public.members for update to authenticated
 using(public.staff_permission('members')) with check(public.staff_permission('members'));

-- Non-member-management staff receive only operational member fields via this
-- permission-checked RPC; private address, emergency contacts and notes stay hidden.
create or replace function public.staff_visible_members()
returns table(
 id uuid,name text,phone text,email text,plan text,plan_id uuid,trainer_id uuid,goal text,
 join_date date,start_date date,expiry_date date,status text,member_code text,qr_token text,
 photo_url text,age integer,gender text,freeze_start date,freeze_end date,frozen_days integer,
 created_at timestamptz
) language plpgsql stable security definer set search_path=public as $$
begin
 if not public.staff_can_any(array['payments','attendance','notifications','reports','plans']) then
  raise exception 'Member operational access permission required';
 end if;
 return query
 select m.id,m.name,m.phone,m.email,m.plan,m.plan_id,m.trainer_id,
        case when public.staff_permission('plans') then m.goal else null end,
        m.join_date,m.start_date,m.expiry_date,m.status,m.member_code,
        case when public.staff_permission('attendance') then m.qr_token else null end,
        case when public.staff_permission('plans') then m.photo_url else null end,
        case when public.staff_permission('plans') then m.age else null end,
        case when public.staff_permission('plans') then m.gender else null end,
        m.freeze_start,m.freeze_end,m.frozen_days,m.created_at
 from public.members m
 where public.staff_can_any(array['payments','attendance','notifications','reports'])
    or (public.staff_permission('plans') and m.trainer_id=public.my_staff_id())
 order by m.created_at desc;
end $$;
revoke all on function public.staff_visible_members() from public,anon;
grant execute on function public.staff_visible_members() to authenticated;

-- Attendance: only scanner-enabled staff may read/write; no staff delete policy.
drop policy if exists attendance_staff on public.attendance;
drop policy if exists attendance_staff_read on public.attendance;
drop policy if exists attendance_staff_insert on public.attendance;
drop policy if exists attendance_staff_update on public.attendance;
create policy attendance_staff_read on public.attendance for select to authenticated
 using(public.staff_permission('attendance'));
create policy attendance_staff_insert on public.attendance for insert to authenticated
 with check(public.staff_permission('attendance') and recorded_by=auth.uid());
create policy attendance_staff_update on public.attendance for update to authenticated
 using(public.staff_permission('attendance')) with check(public.staff_permission('attendance'));

-- Classes and bookings are permission-gated; public users see only published active classes.
drop policy if exists classes_read on public.classes;
create policy classes_read on public.classes for select to authenticated
 using((is_public and is_active) or public.staff_can_any(array['classes','website']));
drop policy if exists classes_staff_write on public.classes;
create policy classes_staff_write on public.classes for insert to authenticated
 with check(public.staff_can_any(array['classes','website']));
drop policy if exists classes_staff_update on public.classes;
create policy classes_staff_update on public.classes for update to authenticated
 using(public.staff_can_any(array['classes','website'])) with check(public.staff_can_any(array['classes','website']));
drop policy if exists bookings_staff on public.class_bookings;
create policy bookings_staff on public.class_bookings for all to authenticated
 using(public.staff_permission('classes')) with check(public.staff_permission('classes'));

-- Enquiries, tasks, membership events and reminders follow their own toggles.
drop policy if exists leads_staff on public.leads;
create policy leads_staff on public.leads for select to authenticated using(public.staff_permission('leads'));
drop policy if exists leads_staff_insert on public.leads;
create policy leads_staff_insert on public.leads for insert to authenticated with check(public.staff_permission('leads'));
drop policy if exists leads_staff_update on public.leads;
create policy leads_staff_update on public.leads for update to authenticated
 using(public.staff_permission('leads')) with check(public.staff_permission('leads'));

drop policy if exists tasks_staff_read on public.tasks;
create policy tasks_staff_read on public.tasks for select to authenticated
 using(public.staff_permission('tasks') or assigned_to=public.my_staff_id());
drop policy if exists tasks_staff_insert on public.tasks;
create policy tasks_staff_insert on public.tasks for insert to authenticated
 with check(public.staff_permission('tasks'));
drop policy if exists tasks_staff_update on public.tasks;
create policy tasks_staff_update on public.tasks for update to authenticated
 using(public.staff_permission('tasks') or assigned_to=public.my_staff_id())
 with check(public.staff_permission('tasks') or assigned_to=public.my_staff_id());

drop policy if exists events_staff_read on public.membership_events;
create policy events_staff_read on public.membership_events for select to authenticated
 using(public.staff_can_any(array['members','payments','reports']));
drop policy if exists events_staff_insert on public.membership_events;
create policy events_staff_insert on public.membership_events for insert to authenticated
 with check(public.staff_can_any(array['members','payments']));

drop policy if exists notifications_staff_read on public.notifications;
create policy notifications_staff_read on public.notifications for select to authenticated
 using(public.staff_permission('notifications'));
drop policy if exists notifications_staff_insert on public.notifications;
create policy notifications_staff_insert on public.notifications for insert to authenticated
 with check(public.staff_permission('notifications'));
drop policy if exists notifications_staff_update on public.notifications;
create policy notifications_staff_update on public.notifications for update to authenticated
 using(public.staff_permission('notifications')) with check(public.staff_permission('notifications'));

drop policy if exists payments_staff on public.payments;
create policy payments_staff on public.payments for select to authenticated
 using(public.staff_permission('reports') or
       (public.staff_permission('payments') and recorded_by=auth.uid()));
drop policy if exists payments_staff_insert on public.payments;
create policy payments_staff_insert on public.payments for insert to authenticated
 with check(public.staff_permission('payments') and recorded_by=auth.uid());
drop policy if exists payments_staff_update on public.payments;
create policy payments_staff_update on public.payments for update to authenticated
 using(public.staff_permission('reports') or
       (public.staff_permission('payments') and recorded_by=auth.uid()))
 with check(public.staff_permission('reports') or
       (public.staff_permission('payments') and recorded_by=auth.uid()));


-- Trainer assignment checks run as a narrow definer helper so trainer RLS does
-- not need broad SELECT access to the private members table.
create or replace function public.is_my_assigned_member(p_member_id uuid) returns boolean
language sql stable security definer set search_path=public as $$
 select exists(select 1 from public.members m where m.id=p_member_id and m.trainer_id=public.my_staff_id())
$$;
revoke all on function public.is_my_assigned_member(uuid) from public,anon;
grant execute on function public.is_my_assigned_member(uuid) to authenticated;

drop policy if exists workout_staff_read on public.workout_plans;
drop policy if exists workout_staff_insert on public.workout_plans;
drop policy if exists workout_staff_update on public.workout_plans;
create policy workout_staff_read on public.workout_plans for select to authenticated
 using(public.staff_permission('plans') and public.is_my_assigned_member(member_id));
create policy workout_staff_insert on public.workout_plans for insert to authenticated
 with check(public.staff_permission('plans') and trainer_id=public.my_staff_id() and public.is_my_assigned_member(member_id));
create policy workout_staff_update on public.workout_plans for update to authenticated
 using(public.staff_permission('plans') and trainer_id=public.my_staff_id() and public.is_my_assigned_member(member_id))
 with check(public.staff_permission('plans') and trainer_id=public.my_staff_id() and public.is_my_assigned_member(member_id));

drop policy if exists diet_staff_read on public.diet_plans;
drop policy if exists diet_staff_insert on public.diet_plans;
drop policy if exists diet_staff_update on public.diet_plans;
create policy diet_staff_read on public.diet_plans for select to authenticated
 using(public.staff_permission('plans') and public.is_my_assigned_member(member_id));
create policy diet_staff_insert on public.diet_plans for insert to authenticated
 with check(public.staff_permission('plans') and trainer_id=public.my_staff_id() and public.is_my_assigned_member(member_id));
create policy diet_staff_update on public.diet_plans for update to authenticated
 using(public.staff_permission('plans') and trainer_id=public.my_staff_id() and public.is_my_assigned_member(member_id))
 with check(public.staff_permission('plans') and trainer_id=public.my_staff_id() and public.is_my_assigned_member(member_id));

drop policy if exists measurements_staff_read on public.body_measurements;
drop policy if exists measurements_staff_insert on public.body_measurements;
drop policy if exists measurements_staff_update on public.body_measurements;
create policy measurements_staff_read on public.body_measurements for select to authenticated
 using(public.staff_permission('plans') and public.is_my_assigned_member(member_id));
create policy measurements_staff_insert on public.body_measurements for insert to authenticated
 with check(public.staff_permission('plans') and public.is_my_assigned_member(member_id));
create policy measurements_staff_update on public.body_measurements for update to authenticated
 using(public.staff_permission('plans') and public.is_my_assigned_member(member_id))
 with check(public.staff_permission('plans') and public.is_my_assigned_member(member_id));

drop policy if exists photos_member_own on public.progress_photos;
drop policy if exists photos_trainer_write on public.progress_photos;
create policy photos_member_own on public.progress_photos for select to authenticated
 using(member_id=public.my_member_id() or (public.staff_permission('plans') and public.is_my_assigned_member(member_id)));
create policy photos_trainer_write on public.progress_photos for all to authenticated
 using(public.staff_permission('plans') and public.is_my_assigned_member(member_id))
 with check(public.staff_permission('plans') and public.is_my_assigned_member(member_id));


-- Required app RPCs: owner staff directory and secure attendance toggle.
create or replace function public.owner_list_staff() returns setof public.staff
language sql stable security definer set search_path=public as $$
 select s.* from public.staff s where public.is_owner() order by s.created_at asc
$$;
revoke all on function public.owner_list_staff() from public,anon;
grant execute on function public.owner_list_staff() to authenticated;

create or replace function public.attendance_toggle(
 p_member_id uuid,p_source text default 'Manual',
 p_checkin_date date default current_date,p_allow_override boolean default false
) returns jsonb language plpgsql security definer set search_path=public as $$
declare
 v_role text;
 v_member public.members%rowtype;
 v_att public.attendance%rowtype;
 v_is_staff boolean;
 v_is_self boolean;
begin
 if auth.uid() is null then raise exception 'Please sign in first.'; end if;
 v_role:=public.current_app_role();
 v_is_staff:=v_role in ('owner','staff');
 v_is_self:=p_member_id=public.my_member_id();
 if not v_is_staff and not (v_role='member' and v_is_self and p_source='Self') then
  raise exception 'You are not allowed to record attendance for this member.';
 end if;
 if v_is_staff and not public.staff_permission('attendance') then
  raise exception 'Your account does not have attendance permission.';
 end if;
 if p_source not in ('Manual','QR','Self') then raise exception 'Invalid attendance source.'; end if;
 if v_role='member' and p_source<>'Self' then raise exception 'Members can only record their own attendance.'; end if;
 if p_checkin_date<>(now() at time zone 'Asia/Kolkata')::date then raise exception 'Attendance can only be recorded for today.'; end if;

 select * into v_member from public.members where id=p_member_id for update;
 if not found then raise exception 'Member not found.'; end if;
 select * into v_att from public.attendance
  where member_id=p_member_id and checkin_date=p_checkin_date for update;
 if found then
  if v_att.checked_out_at is null then
   update public.attendance set checked_out_at=now()
    where id=v_att.id returning * into v_att;
   return to_jsonb(v_att)||jsonb_build_object('action','checked_out');
  end if;
  raise exception 'Attendance for this member is already completed today.';
 end if;
 if (v_member.status<>'Active' or (v_member.expiry_date is not null and v_member.expiry_date<p_checkin_date))
    and not (v_is_staff and p_allow_override and (public.is_owner() or public.staff_permission('can_override_attendance'))) then
  raise exception 'Membership is inactive or expired. Owner/staff must confirm an override.';
 end if;
 if v_member.status='Frozen' and not (v_is_staff and p_allow_override) then
  raise exception 'Membership is frozen. Owner/staff must confirm an override.';
 end if;
 insert into public.attendance(member_id,checkin_date,source,recorded_by)
  values(p_member_id,p_checkin_date,p_source,auth.uid()) returning * into v_att;
 return to_jsonb(v_att)||jsonb_build_object('action','checked_in');
exception when unique_violation then
 raise exception 'Attendance already exists for this member and date. Refresh and try again.';
end $$;
revoke all on function public.attendance_toggle(uuid,text,date,boolean) from public,anon;
grant execute on function public.attendance_toggle(uuid,text,date,boolean) to authenticated;


-- Refresh safe member summary with per-cycle balance totals for fee collection.
drop function if exists public.staff_visible_members();
create function public.staff_visible_members()
returns table(
 id uuid,name text,phone text,email text,plan text,plan_id uuid,trainer_id uuid,goal text,
 join_date date,start_date date,expiry_date date,status text,member_code text,qr_token text,
 photo_url text,age integer,gender text,freeze_start date,freeze_end date,frozen_days integer,
 created_at timestamptz,total_fee numeric,paid_amount numeric,due_amount numeric
) language plpgsql stable security definer set search_path=public as $$
begin
 if not public.staff_can_any(array['payments','attendance','notifications','reports','plans']) then
  raise exception 'Member operational access permission required';
 end if;
 return query
 select m.id,m.name,m.phone,m.email,m.plan,m.plan_id,m.trainer_id,
        case when public.staff_permission('plans') then m.goal else null end,
        m.join_date,m.start_date,m.expiry_date,m.status,m.member_code,
        case when public.staff_permission('attendance') then m.qr_token else null end,
        case when public.staff_permission('plans') then m.photo_url else null end,
        case when public.staff_permission('plans') then m.age else null end,
        case when public.staff_permission('plans') then m.gender else null end,
        m.freeze_start,m.freeze_end,m.frozen_days,m.created_at,
        case when public.staff_can_any(array['payments','reports']) then bal.total_fee else null end,
        case when public.staff_can_any(array['payments','reports']) then bal.paid_amount else null end,
        case when public.staff_can_any(array['payments','reports']) then bal.due_amount else null end
 from public.members m
 left join lateral (
  select sum(x.total_fee) as total_fee,
         sum(x.due_amount) as due_amount,
         (select case when exists(
           select 1 from public.payments p3 where p3.member_id=m.id and coalesce(p3.payment_type,'')<>'Refund'
            and p3.period_start is not distinct from coalesce(m.start_date,m.join_date)
            and p3.period_end is not distinct from m.expiry_date
          ) then
           (select coalesce(sum(p2.amount),0) from public.payments p2 where p2.member_id=m.id
            and coalesce(p2.payment_type,'')<>'Refund'
            and p2.period_start is not distinct from coalesce(m.start_date,m.join_date)
            and p2.period_end is not distinct from m.expiry_date)
          else
           (select coalesce(sum(p2.amount),0) from public.payments p2 where p2.member_id=m.id
            and coalesce(p2.payment_type,'')<>'Refund')
          end) as paid_amount
  from (
   select distinct on (coalesce(p.period_start::text,''),coalesce(p.period_end::text,''))
          coalesce(p.total_fee,0) as total_fee,coalesce(p.due_amount,0) as due_amount
   from public.payments p
   where p.member_id=m.id and coalesce(p.payment_type,'')<>'Refund'
   order by coalesce(p.period_start::text,''),coalesce(p.period_end::text,''),p.paid_on desc,p.created_at desc
  ) x
 ) bal on true
 where public.staff_can_any(array['payments','attendance','notifications','reports'])
    or (public.staff_permission('plans') and m.trainer_id=public.my_staff_id())
 order by m.created_at desc;
end $$;
revoke all on function public.staff_visible_members() from public,anon;
grant execute on function public.staff_visible_members() to authenticated;


create or replace function public.update_my_member_contact(
 p_emergency_name text,p_emergency_phone text,p_photo_url text
) returns void language plpgsql security definer set search_path=public as $$
begin
 if public.current_app_role()<>'member' then raise exception 'Only a member can edit their own emergency contact and photo.'; end if;
 update public.members set emergency_name=nullif(trim(p_emergency_name),''),
  emergency_phone=nullif(trim(p_emergency_phone),''),
  photo_url=coalesce(nullif(p_photo_url,''),photo_url)
 where user_id=auth.uid();
 if not found then raise exception 'No member record is linked to this login.'; end if;
end $$;
revoke all on function public.update_my_member_contact(text,text,text) from public,anon;
grant execute on function public.update_my_member_contact(text,text,text) to authenticated;


-- Disable legacy broad member self-edit RPCs; the scoped contact/photo RPC above
-- is the only member self-edit path.
revoke all on function public.update_my_member_profile(text,text,text,text,text) from public,anon,authenticated;
revoke all on function public.update_my_member_profile_v2(text,text,text,text,text,text,date,integer,text,text) from public,anon,authenticated;


-- Member freeze requests: members request; owner or member-authorised staff review.
create table if not exists public.member_freeze_requests (
 id uuid primary key default gen_random_uuid(),
 member_id uuid not null references public.members(id) on delete cascade,
 requested_start date not null,
 requested_end date not null,
 reason text,
 status text not null default 'Pending' check(status in ('Pending','Approved','Rejected')),
 review_note text,
 reviewed_by uuid references auth.users(id) on delete set null,
 reviewed_at timestamptz,
 created_at timestamptz not null default now(),
 check(requested_end>=requested_start)
);
create index if not exists member_freeze_requests_status_idx on public.member_freeze_requests(status,created_at desc);
alter table public.member_freeze_requests enable row level security;
drop policy if exists freeze_requests_owner_all on public.member_freeze_requests;
create policy freeze_requests_owner_all on public.member_freeze_requests for all to authenticated
 using(public.is_owner()) with check(public.is_owner());
drop policy if exists freeze_requests_member_read on public.member_freeze_requests;
create policy freeze_requests_member_read on public.member_freeze_requests for select to authenticated
 using(member_id=public.my_member_id());
drop policy if exists freeze_requests_staff_read on public.member_freeze_requests;
create policy freeze_requests_staff_read on public.member_freeze_requests for select to authenticated
 using(public.staff_permission('members'));
grant select on public.member_freeze_requests to authenticated;
revoke insert,update,delete on public.member_freeze_requests from authenticated;

create or replace function public.request_member_freeze(p_start date,p_end date,p_reason text default null)
returns uuid language plpgsql security definer set search_path=public as $$
declare mid uuid:=public.my_member_id(); rid uuid;
begin
 if public.current_app_role()<>'member' or mid is null then raise exception 'Only a linked member can request a freeze.'; end if;
 if p_start is null or p_end is null or p_end<p_start or p_start<(now() at time zone 'Asia/Kolkata')::date then raise exception 'Choose a valid future freeze date range.'; end if;
 if not exists(select 1 from public.members where id=mid and status='Active') then raise exception 'Only active memberships can request a freeze.'; end if;
 if exists(select 1 from public.member_freeze_requests where member_id=mid and status='Pending') then
  raise exception 'You already have a pending freeze request.';
 end if;
 insert into public.member_freeze_requests(member_id,requested_start,requested_end,reason)
  values(mid,p_start,p_end,nullif(trim(p_reason),'')) returning id into rid;
 return rid;
end $$;
revoke all on function public.request_member_freeze(date,date,text) from public,anon;
grant execute on function public.request_member_freeze(date,date,text) to authenticated;

create or replace function public.review_member_freeze_request(p_request_id uuid,p_approved boolean,p_note text default null)
returns void language plpgsql security definer set search_path=public as $$
declare r public.member_freeze_requests%rowtype;
begin
 if not public.is_owner() and not public.staff_permission('members') then
  raise exception 'Members permission is required to review freeze requests.';
 end if;
 select * into r from public.member_freeze_requests where id=p_request_id for update;
 if not found then raise exception 'Freeze request not found.'; end if;
 if r.status<>'Pending' then raise exception 'This freeze request has already been reviewed.'; end if;
 update public.member_freeze_requests set status=case when p_approved then 'Approved' else 'Rejected' end,
  review_note=nullif(trim(p_note),''),reviewed_by=auth.uid(),reviewed_at=now() where id=p_request_id;
 if p_approved then
  update public.members set status='Frozen',freeze_start=r.requested_start,freeze_end=r.requested_end,
   frozen_days=(r.requested_end-r.requested_start)+1 where id=r.member_id;
 end if;
end $$;
revoke all on function public.review_member_freeze_request(uuid,boolean,text) from public,anon;
grant execute on function public.review_member_freeze_request(uuid,boolean,text) to authenticated;



drop policy if exists member_assigned_trainer_read on public.staff;
create or replace function public.member_assigned_trainer()
returns table(id uuid,name text,role text,specialty text,photo_url text,status text)
language sql stable security definer set search_path=public as $$
 select s.id,s.name,s.role,s.specialty,s.photo_url,s.status
 from public.staff s join public.members m on m.trainer_id=s.id
 where m.user_id=auth.uid() and public.current_app_role()='member' and s.status='Active'
$$;
revoke all on function public.member_assigned_trainer() from public,anon;
grant execute on function public.member_assigned_trainer() to authenticated;


-- Authenticated users may read only public-safe staff columns directly.
drop view if exists public.staff_self;
revoke select on public.staff from authenticated;
revoke select(phone,email,date_of_birth,joining_date,address,emergency_name,emergency_phone,salary_day,permissions,branch_id,username,user_id,created_at) on public.staff from authenticated;
grant select(id,name,role,specialty,is_trainer,status,photo_url,bio,is_public,website_sort) on public.staff to authenticated;

create or replace function public.my_staff_profile() returns jsonb
language sql stable security definer set search_path=public as $$
 select jsonb_build_object(
  'id',s.id,'name',s.name,'phone',s.phone,'email',s.email,'role',s.role,
  'is_trainer',s.is_trainer,'specialty',s.specialty,'bio',s.bio,'is_public',s.is_public,
  'status',s.status,'photo_url',s.photo_url,'date_of_birth',s.date_of_birth,
  'joining_date',s.joining_date,'address',s.address,'emergency_name',s.emergency_name,
  'emergency_phone',s.emergency_phone,'salary',null,'salary_day',s.salary_day,
  'permissions',s.permissions,'branch_id',s.branch_id,'username',s.username,
  'website_sort',s.website_sort,'user_id',s.user_id,'created_at',s.created_at
 )
 from public.staff s where s.user_id=auth.uid() and public.current_app_role()='staff' limit 1
$$;
revoke all on function public.my_staff_profile() from public,anon;
grant execute on function public.my_staff_profile() to authenticated;

create or replace function public.staff_directory_for_app()
returns table(id uuid,name text,role text,specialty text,is_trainer boolean,status text)
language plpgsql stable security definer set search_path=public as $$
begin
 if not public.is_owner() and not public.staff_permission('classes') then
  raise exception 'Classes permission is required to view the staff directory.';
 end if;
 return query select s.id,s.name,s.role,s.specialty,s.is_trainer,s.status
  from public.staff s where s.status='Active' order by s.name;
end $$;
revoke all on function public.staff_directory_for_app() from public,anon;
grant execute on function public.staff_directory_for_app() to authenticated;


create or replace function public.update_my_member_contact_and_measurement(
 p_emergency_name text,p_emergency_phone text,p_photo_url text,
 p_height_cm numeric default null,p_weight_kg numeric default null
) returns void language plpgsql security definer set search_path=public as $$
declare mid uuid:=public.my_member_id();
begin
 if public.current_app_role()<>'member' or mid is null then
  raise exception 'Only a linked member can edit their own emergency contact, photo and initial measurements.';
 end if;
 update public.members set emergency_name=nullif(trim(p_emergency_name),''),
  emergency_phone=nullif(trim(p_emergency_phone),''),
  photo_url=coalesce(nullif(p_photo_url,''),photo_url)
 where id=mid;
 if p_height_cm is not null or p_weight_kg is not null then
  if (p_height_cm is not null and p_height_cm<=0) or (p_weight_kg is not null and p_weight_kg<=0) then
   raise exception 'Height and weight must be positive numbers.';
  end if;
  if exists(select 1 from public.body_measurements where member_id=mid) then
   raise exception 'An initial measurement already exists. Ask your trainer to update progress measurements.';
  end if;
  insert into public.body_measurements(member_id,measured_on,height_cm,weight_kg,notes)
   values(mid,(now() at time zone 'Asia/Kolkata')::date,p_height_cm,p_weight_kg,'Member-provided initial baseline');
 end if;
end $$;
revoke all on function public.update_my_member_contact_and_measurement(text,text,text,numeric,numeric) from public,anon;
grant execute on function public.update_my_member_contact_and_measurement(text,text,text,numeric,numeric) to authenticated;


create or replace function public.update_my_staff_profile(
 p_photo_url text,p_emergency_name text,p_emergency_phone text,p_address text
) returns void language plpgsql security definer set search_path=public as $$
begin
 if public.current_app_role()<>'staff' then raise exception 'Only a staff member can edit their own profile details.'; end if;
 update public.staff set photo_url=coalesce(nullif(p_photo_url,''),photo_url),
  emergency_name=nullif(trim(p_emergency_name),''),emergency_phone=nullif(trim(p_emergency_phone),''),
  address=nullif(trim(p_address),'')
 where user_id=auth.uid() and status='Active';
 if not found then raise exception 'No active staff record is linked to this login.'; end if;
end $$;
revoke all on function public.update_my_staff_profile(text,text,text,text) from public,anon;
grant execute on function public.update_my_staff_profile(text,text,text,text) to authenticated;


alter table public.body_measurements add column if not exists hips_cm numeric;
alter table public.body_measurements add column if not exists biceps_cm numeric;
alter table public.body_measurements add column if not exists thighs_cm numeric;


-- CRM follow-up workflow fields (safe to re-run).
alter table public.leads add column if not exists follow_up_date date;
alter table public.leads add column if not exists assigned_to uuid;
do $$ begin
 if not exists (select 1 from pg_constraint where conname='leads_assigned_to_fkey' and conrelid='public.leads'::regclass) then
  alter table public.leads add constraint leads_assigned_to_fkey foreign key (assigned_to) references public.staff(id) on delete set null;
 end if;
end $$;
create index if not exists leads_follow_up_date_idx on public.leads(follow_up_date);
create index if not exists leads_assigned_to_idx on public.leads(assigned_to);


-- Add covering indexes for foreign-key lookups on all public tables.
-- This is idempotent and keeps member, payment, booking and staff lookups responsive.
do $$
declare r record; idx text;
begin
 for r in
  select c.conrelid::regclass as tbl, c.conkey,
         string_agg(quote_ident(a.attname), ', ' order by k.ord) as col_list,
         string_agg(a.attname, '_' order by k.ord) as col_slug
  from pg_constraint c
  cross join lateral unnest(c.conkey) with ordinality as k(attnum,ord)
  join pg_attribute a on a.attrelid=c.conrelid and a.attnum=k.attnum
  where c.contype='f' and c.connamespace='public'::regnamespace
  group by c.conrelid,c.conkey
 loop
  idx := 'idx_fk_' || replace(r.tbl::text,'.','_') || '_' || left(r.col_slug,35);
  execute format('create index if not exists %I on %s (%s)',idx,r.tbl,r.col_list);
 end loop;
end $$;


-- Restrict privileged SECURITY DEFINER RPCs from PUBLIC/anonymous callers.
-- Keep signed-in member/owner actions available to authenticated users only.
revoke execute on function public.book_class(uuid,date) from public, anon;
revoke execute on function public.current_app_role() from public, anon;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.is_owner() from public, anon;
revoke execute on function public.is_staff_or_owner() from public, anon;
revoke execute on function public.my_member_id() from public, anon;
revoke execute on function public.my_staff_id() from public, anon;
revoke execute on function public.protect_profile_role() from public, anon, authenticated;
revoke execute on function public.save_website_trainer(uuid,text,text,text,text,text,boolean,text,integer) from public, anon;
revoke execute on function public.update_my_member_profile(text,text,text,text,text) from public, anon;
revoke execute on function public.update_my_member_profile_v2(text,text,text,text,text,text,date,integer,text,text) from public, anon;
grant execute on function public.book_class(uuid,date) to authenticated;
grant execute on function public.current_app_role() to authenticated;
grant execute on function public.is_owner() to authenticated;
grant execute on function public.is_staff_or_owner() to authenticated;
grant execute on function public.my_member_id() to authenticated;
grant execute on function public.my_staff_id() to authenticated;
grant execute on function public.save_website_trainer(uuid,text,text,text,text,text,boolean,text,integer) to authenticated;
grant execute on function public.update_my_member_profile(text,text,text,text,text) to authenticated;
grant execute on function public.update_my_member_profile_v2(text,text,text,text,text,text,date,integer,text,text) to authenticated;
