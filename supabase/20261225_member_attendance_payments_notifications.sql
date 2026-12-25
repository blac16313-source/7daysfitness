-- 7DaysFitness expansion migration. Run AFTER supabase/schema.sql base sections,
-- or simply run the full updated supabase/schema.sql (idempotent). Safe to re-run.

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
