-- 2026-12-30 GGMS-equivalent build: profile pages, membership categories,
-- enquiry workflow, reports data, engagement templates, events/offers/
-- feedback, inventory purchases, QR tokens. Gym isolation on every new
-- table (gym_id + RLS + set_gym_id trigger). Existing members/payments
-- are preserved; only additive columns with defaults are added.

-- Backup before migration (idempotent: first run wins).
create schema if not exists backup_20261230_ggms;
create table if not exists backup_20261230_ggms.members as select * from public.members;
create table if not exists backup_20261230_ggms.payments as select * from public.payments;
create table if not exists backup_20261230_ggms.profiles as select * from public.profiles;
create table if not exists backup_20261230_ggms.settings as select * from public.settings;
create table if not exists backup_20261230_ggms.plans as select * from public.plans;
create table if not exists backup_20261230_ggms.staff as select * from public.staff;

-- ---------- Additive columns ----------
alter table public.profiles add column if not exists contact_email text;
alter table public.profiles add column if not exists emergency_name text;
alter table public.profiles add column if not exists emergency_phone text;

alter table public.staff add column if not exists gender text;

alter table public.members add column if not exists category text not null default 'Regular'
  check (category in ('Regular','VIP','PT','GroupX','Sports'));
alter table public.members add column if not exists is_blocked boolean not null default false;
alter table public.members add column if not exists blocked_reason text;
alter table public.members add column if not exists deleted_at timestamptz;
alter table public.members add column if not exists gift_days integer not null default 0;
alter table public.members add column if not exists referred_by_member_id uuid references public.members(id) on delete set null;
alter table public.members add column if not exists referred_by_name text;
alter table public.members add column if not exists batch text;

alter table public.plans add column if not exists category text not null default 'Regular'
  check (category in ('Regular','VIP','PT','GroupX','Sports'));
alter table public.plans add column if not exists tax_rate numeric not null default 0;
alter table public.plans add column if not exists incentive_percent numeric not null default 0;
alter table public.plans add column if not exists admission_fee numeric not null default 0;

alter table public.payments add column if not exists tax_amount numeric not null default 0;
alter table public.payments add column if not exists incentive_amount numeric not null default 0;
alter table public.payments add column if not exists sold_by_staff_id uuid references public.staff(id) on delete set null;
alter table public.payments add column if not exists payment_source text not null default 'Counter';

alter table public.leads add column if not exists category text;
alter table public.leads add column if not exists booking_date date;
alter table public.leads add column if not exists booking_time text;

alter table public.classes add column if not exists category text;

alter table public.diet_plans add column if not exists template_id uuid;
alter table public.diet_plans add column if not exists diet_type text;
alter table public.workout_plans add column if not exists template_id uuid;
alter table public.workout_plans add column if not exists days_per_week integer;

alter table public.body_measurements add column if not exists hips_cm numeric;
alter table public.body_measurements add column if not exists biceps_cm numeric;
alter table public.body_measurements add column if not exists thighs_cm numeric;

alter table public.settings add column if not exists attendance_token text;
alter table public.settings add column if not exists tax_rate numeric not null default 0;
alter table public.settings add column if not exists whatsapp_template text;
alter table public.settings add column if not exists sms_template text;
alter table public.settings add column if not exists food_guide text;
alter table public.settings add column if not exists diet_tips text;
alter table public.settings add column if not exists workout_guide text;
alter table public.settings add column if not exists workout_tips text;
update public.settings
   set attendance_token = '7DF-ATT-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,10))
 where attendance_token is null;

-- ---------- New tables ----------
create table if not exists public.diet_templates (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms(id),
  name text not null,
  diet_type text not null default 'Vegetarian'
    check (diet_type in ('Vegan','Vegetarian','Non-Vegetarian','Eggetarian')),
  details text, calories integer, remark text,
  created_by uuid, created_at timestamptz not null default now()
);
create table if not exists public.workout_templates (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms(id),
  name text not null, days_per_week integer, details text, remark text,
  created_by uuid, created_at timestamptz not null default now()
);
create table if not exists public.gym_events (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms(id),
  title text not null, description text, event_date date not null,
  event_time text, location text, is_promotion boolean not null default false,
  created_by uuid, created_at timestamptz not null default now()
);
create table if not exists public.offers_gallery (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms(id),
  name text not null, item_type text not null default 'offer'
    check (item_type in ('offer','gallery')),
  image_url text, description text, is_public boolean not null default true,
  created_at timestamptz not null default now()
);
create table if not exists public.feedback (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms(id),
  name text not null, mobile text, email text, message text not null,
  status text not null default 'New' check (status in ('New','Read','Resolved')),
  created_at timestamptz not null default now()
);
create table if not exists public.inventory_purchases (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms(id),
  item_id uuid not null references public.inventory_items(id) on delete cascade,
  supplier text, quantity integer not null check (quantity > 0),
  unit_cost numeric not null default 0, total numeric not null default 0,
  purchased_on date not null default current_date, note text,
  created_by uuid, created_at timestamptz not null default now()
);
create table if not exists public.communication_log (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms(id),
  member_id uuid references public.members(id) on delete cascade,
  lead_id uuid references public.leads(id) on delete cascade,
  channel text not null default 'Note', note text not null,
  next_follow_up date, created_by uuid, created_at timestamptz not null default now()
);
create table if not exists public.class_categories (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms(id),
  name text not null, description text,
  created_at timestamptz not null default now()
);

-- RLS + gym trigger + grants for every new table
do $$
declare t text;
begin
  foreach t in array array['diet_templates','workout_templates','gym_events',
    'offers_gallery','feedback','inventory_purchases','communication_log','class_categories']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop trigger if exists set_gym_id_%s on public.%I', t, t);
    execute format('create trigger set_gym_id_%s before insert on public.%I
                    for each row execute function public.set_gym_id()', t, t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('drop policy if exists %s_owner_all on public.%I', t, t);
    execute format('create policy %s_owner_all on public.%I for all to authenticated
                    using (public.is_owner() and gym_id = public.current_gym_id())
                    with check (public.is_owner() and gym_id = public.current_gym_id())', t, t);
  end loop;
end $$;

-- Staff / member policies per table
drop policy if exists diet_templates_staff on public.diet_templates;
create policy diet_templates_staff on public.diet_templates for all to authenticated
  using (public.staff_permission('can_assign_plans') and gym_id = public.current_gym_id())
  with check (public.staff_permission('can_assign_plans') and gym_id = public.current_gym_id());
drop policy if exists diet_templates_member_read on public.diet_templates;
create policy diet_templates_member_read on public.diet_templates for select to authenticated
  using (gym_id = public.current_gym_id());

drop policy if exists workout_templates_staff on public.workout_templates;
create policy workout_templates_staff on public.workout_templates for all to authenticated
  using (public.staff_permission('can_assign_plans') and gym_id = public.current_gym_id())
  with check (public.staff_permission('can_assign_plans') and gym_id = public.current_gym_id());
drop policy if exists workout_templates_member_read on public.workout_templates;
create policy workout_templates_member_read on public.workout_templates for select to authenticated
  using (gym_id = public.current_gym_id());

drop policy if exists gym_events_staff on public.gym_events;
create policy gym_events_staff on public.gym_events for all to authenticated
  using (public.staff_can_any(array['notices','classes','website']) and gym_id = public.current_gym_id())
  with check (public.staff_can_any(array['notices','classes','website']) and gym_id = public.current_gym_id());
drop policy if exists gym_events_read on public.gym_events;
create policy gym_events_read on public.gym_events for select to authenticated
  using (gym_id = public.current_gym_id());

drop policy if exists offers_gallery_staff on public.offers_gallery;
create policy offers_gallery_staff on public.offers_gallery for all to authenticated
  using (public.staff_can_any(array['notices','website']) and gym_id = public.current_gym_id())
  with check (public.staff_can_any(array['notices','website']) and gym_id = public.current_gym_id());
drop policy if exists offers_gallery_read on public.offers_gallery;
create policy offers_gallery_read on public.offers_gallery for select to authenticated
  using (gym_id = public.current_gym_id() and is_public);

drop policy if exists feedback_staff on public.feedback;
create policy feedback_staff on public.feedback for all to authenticated
  using (public.staff_permission('leads') and gym_id = public.current_gym_id())
  with check (public.staff_permission('leads') and gym_id = public.current_gym_id());
drop policy if exists feedback_member_insert on public.feedback;
create policy feedback_member_insert on public.feedback for insert to authenticated
  with check (gym_id = public.current_gym_id());
drop policy if exists feedback_public_insert on public.feedback;
create policy feedback_public_insert on public.feedback for insert to anon
  with check (char_length(name) between 1 and 120
              and char_length(message) between 1 and 2000
              and (gym_id = public.default_gym_id() or public.is_active_gym(gym_id)));
grant insert on public.feedback to anon;

drop policy if exists inventory_purchases_staff on public.inventory_purchases;
create policy inventory_purchases_staff on public.inventory_purchases for select to authenticated
  using (public.staff_permission('can_use_pos') and gym_id = public.current_gym_id());

drop policy if exists communication_log_staff on public.communication_log;
create policy communication_log_staff on public.communication_log for all to authenticated
  using (public.staff_can_any(array['members','leads','notifications']) and gym_id = public.current_gym_id())
  with check (public.staff_can_any(array['members','leads','notifications']) and gym_id = public.current_gym_id());
drop policy if exists communication_log_member_read on public.communication_log;
create policy communication_log_member_read on public.communication_log for select to authenticated
  using (member_id = public.my_member_id() and gym_id = public.current_gym_id());

drop policy if exists class_categories_staff on public.class_categories;
create policy class_categories_staff on public.class_categories for all to authenticated
  using (public.staff_permission('classes') and gym_id = public.current_gym_id())
  with check (public.staff_permission('classes') and gym_id = public.current_gym_id());
drop policy if exists class_categories_read on public.class_categories;
create policy class_categories_read on public.class_categories for select to authenticated
  using (gym_id = public.current_gym_id());

-- ---------- P0: missing live RPCs (gym-scoped versions) ----------
create or replace function public.my_staff_profile() returns jsonb
language sql stable security definer set search_path=public as $$
 select jsonb_build_object(
  'id',s.id,'gym_id',s.gym_id,'name',s.name,'phone',s.phone,'email',s.email,'role',s.role,
  'gender',s.gender,'is_trainer',s.is_trainer,'specialty',s.specialty,'bio',s.bio,'is_public',s.is_public,
  'status',s.status,'photo_url',s.photo_url,'date_of_birth',s.date_of_birth,
  'joining_date',s.joining_date,'address',s.address,'emergency_name',s.emergency_name,
  'emergency_phone',s.emergency_phone,'salary',null,'salary_day',s.salary_day,
  'permissions',s.permissions,'branch_id',s.branch_id,'username',s.username,
  'website_sort',s.website_sort,'user_id',s.user_id,'created_at',s.created_at)
 from public.staff s
 where s.user_id=auth.uid() and s.gym_id=public.current_gym_id()
   and public.current_app_role()='staff' limit 1
$$;
revoke all on function public.my_staff_profile() from public,anon;
grant execute on function public.my_staff_profile() to authenticated;

drop function if exists public.staff_visible_members();
create function public.staff_visible_members()
returns table(
 id uuid,name text,phone text,email text,plan text,plan_id uuid,trainer_id uuid,goal text,
 join_date date,start_date date,expiry_date date,status text,member_code text,qr_token text,
 photo_url text,age integer,gender text,freeze_start date,freeze_end date,frozen_days integer,
 created_at timestamptz,total_fee numeric,paid_amount numeric,due_amount numeric,
 category text,is_blocked boolean,deleted_at timestamptz,batch text,address text,
 emergency_name text,emergency_phone text,date_of_birth date,gift_days integer,
 referred_by_name text,gym_id uuid
) language plpgsql stable security definer set search_path=public as $$
begin
 if not public.staff_can_any(array['payments','attendance','notifications','reports','plans','members']) then
  raise exception 'Member operational access permission required';
 end if;
 return query
 select m.id,m.name,m.phone,m.email,m.plan,m.plan_id,m.trainer_id,
        case when public.staff_can_any(array['plans','members']) then m.goal else null end,
        m.join_date,m.start_date,m.expiry_date,m.status,m.member_code,
        case when public.staff_permission('attendance') then m.qr_token else null end,
        m.photo_url,
        case when public.staff_can_any(array['plans','members']) then m.age else null end,
        case when public.staff_can_any(array['plans','members']) then m.gender else null end,
        m.freeze_start,m.freeze_end,m.frozen_days,m.created_at,
        case when public.staff_can_any(array['payments','reports']) then bal.total_fee else null end,
        case when public.staff_can_any(array['payments','reports']) then bal.paid_amount else null end,
        case when public.staff_can_any(array['payments','reports']) then bal.due_amount else null end,
        m.category,m.is_blocked,m.deleted_at,m.batch,
        case when public.staff_can_any(array['members','plans']) then m.address else null end,
        case when public.staff_can_any(array['members','plans']) then m.emergency_name else null end,
        case when public.staff_can_any(array['members','plans']) then m.emergency_phone else null end,
        case when public.staff_can_any(array['members','plans']) then m.date_of_birth else null end,
        m.gift_days,m.referred_by_name,m.gym_id
 from public.members m
 left join lateral (
  select sum(x.total_fee) as total_fee, sum(x.due_amount) as due_amount,
   (select coalesce(sum(p2.amount),0) from public.payments p2
     where p2.member_id=m.id and coalesce(p2.payment_type,'')<>'Refund') as paid_amount
  from (
   select distinct on (coalesce(p.period_start::text,''),coalesce(p.period_end::text,''))
          coalesce(p.total_fee,0) as total_fee, coalesce(p.due_amount,0) as due_amount
   from public.payments p
   where p.member_id=m.id and coalesce(p.payment_type,'')<>'Refund'
   order by coalesce(p.period_start::text,''),coalesce(p.period_end::text,''),
            p.paid_on desc,p.created_at desc
  ) x
 ) bal on true
 where m.gym_id = public.current_gym_id()
   and (public.staff_can_any(array['payments','attendance','notifications','reports','members'])
        or (public.staff_permission('plans') and m.trainer_id=public.my_staff_id()))
 order by m.created_at desc;
end $$;
revoke all on function public.staff_visible_members() from public,anon;
grant execute on function public.staff_visible_members() to authenticated;

create or replace function public.staff_directory_for_app()
returns table(id uuid,name text,role text,specialty text,is_trainer boolean,status text)
language plpgsql stable security definer set search_path=public as $$
begin
 if not public.is_owner()
    and not public.staff_can_any(array['classes','plans','members','leads']) then
  raise exception 'Staff directory permission required.';
 end if;
 return query select s.id,s.name,s.role,s.specialty,s.is_trainer,s.status
  from public.staff s
  where s.status='Active' and s.gym_id=public.current_gym_id() order by s.name;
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
 where id=mid and gym_id=public.current_gym_id();
 if p_height_cm is not null or p_weight_kg is not null then
  if (p_height_cm is not null and p_height_cm<=0) or (p_weight_kg is not null and p_weight_kg<=0) then
   raise exception 'Height and weight must be positive numbers.';
  end if;
  if exists(select 1 from public.body_measurements where member_id=mid) then
   raise exception 'An initial measurement already exists. Ask your trainer to update progress measurements.';
  end if;
  insert into public.body_measurements(member_id,gym_id,measured_on,height_cm,weight_kg,notes)
   values(mid,public.current_gym_id(),(now() at time zone 'Asia/Kolkata')::date,
          p_height_cm,p_weight_kg,'Member-provided initial baseline');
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
 where user_id=auth.uid() and gym_id=public.current_gym_id() and status='Active';
 if not found then raise exception 'No active staff record is linked to this login.'; end if;
end $$;
revoke all on function public.update_my_staff_profile(text,text,text,text) from public,anon;
grant execute on function public.update_my_staff_profile(text,text,text,text) to authenticated;

-- ---------- My Profile for every role ----------
-- Edits ONLY basic personal details. Plan/fees/expiry/dues/attendance/
-- salary/permissions are never touched here; member/staff duplicates
-- are synced from the same values.
create or replace function public.update_my_profile(
 p_name text, p_phone text, p_contact_email text, p_photo_url text,
 p_date_of_birth date, p_gender text, p_address text,
 p_emergency_name text, p_emergency_phone text
) returns jsonb language plpgsql security definer set search_path=public as $$
declare v_role text := public.current_app_role(); v_profile public.profiles%rowtype;
begin
 if auth.uid() is null then raise exception 'Please sign in first.'; end if;
 if nullif(trim(coalesce(p_name,'')),'') is null then raise exception 'Name is required.'; end if;
 if nullif(trim(coalesce(p_phone,'')),'') is null then raise exception 'Phone is required.'; end if;
 update public.profiles set
   full_name=trim(p_name), phone=trim(p_phone),
   contact_email=nullif(trim(coalesce(p_contact_email,'')),''),
   photo_url=coalesce(nullif(p_photo_url,''),photo_url),
   date_of_birth=p_date_of_birth, gender=nullif(trim(coalesce(p_gender,'')),''),
   address=nullif(trim(coalesce(p_address,'')),''),
   emergency_name=nullif(trim(coalesce(p_emergency_name,'')),''),
   emergency_phone=nullif(trim(coalesce(p_emergency_phone,'')),''),
   profile_completed=true, profile_updated_at=now()
 where id=auth.uid() returning * into v_profile;
 if not found then raise exception 'No profile found for this login.'; end if;
 if v_role='member' then
  update public.members set
    name=trim(p_name), phone=trim(p_phone),
    email=nullif(trim(coalesce(p_contact_email,'')),''),
    photo_url=coalesce(nullif(p_photo_url,''),photo_url),
    date_of_birth=p_date_of_birth, gender=nullif(trim(coalesce(p_gender,'')),''),
    address=nullif(trim(coalesce(p_address,'')),''),
    emergency_name=nullif(trim(coalesce(p_emergency_name,'')),''),
    emergency_phone=nullif(trim(coalesce(p_emergency_phone,'')),'')
  where user_id=auth.uid() and gym_id=public.current_gym_id();
 elsif v_role='staff' then
  update public.staff set
    name=trim(p_name), phone=trim(p_phone),
    email=nullif(trim(coalesce(p_contact_email,'')),''),
    photo_url=coalesce(nullif(p_photo_url,''),photo_url),
    date_of_birth=p_date_of_birth, gender=nullif(trim(coalesce(p_gender,'')),''),
    address=nullif(trim(coalesce(p_address,'')),''),
    emergency_name=nullif(trim(coalesce(p_emergency_name,'')),''),
    emergency_phone=nullif(trim(coalesce(p_emergency_phone,'')),'')
  where user_id=auth.uid() and gym_id=public.current_gym_id();
 end if;
 return to_jsonb(v_profile);
end $$;
revoke all on function public.update_my_profile(text,text,text,text,date,text,text,text,text) from public,anon;
grant execute on function public.update_my_profile(text,text,text,text,date,text,text,text,text) to authenticated;

-- ---------- Engagement assignment ----------
create or replace function public.assign_diet_template(
 p_template_id uuid, p_member_id uuid, p_starts_on date default null, p_ends_on date default null
) returns uuid language plpgsql security definer set search_path=public as $$
declare t public.diet_templates%rowtype; m public.members%rowtype; rid uuid;
begin
 select * into t from public.diet_templates
  where id=p_template_id and gym_id=public.current_gym_id();
 if not found then raise exception 'Diet plan not found in this gym.'; end if;
 select * into m from public.members
  where id=p_member_id and gym_id=public.current_gym_id() and deleted_at is null;
 if not found then raise exception 'Member not found in this gym.'; end if;
 if not public.is_owner() and not (public.staff_permission('can_assign_plans')
      and m.trainer_id=public.my_staff_id()) then
  raise exception 'Only the owner or the member''s trainer can assign a diet plan.';
 end if;
 insert into public.diet_plans(member_id,trainer_id,title,details,calories,starts_on,ends_on,gym_id,template_id,diet_type)
 values(p_member_id, coalesce(public.my_staff_id(), m.trainer_id), t.name, t.details,
        t.calories, p_starts_on, p_ends_on, public.current_gym_id(), t.id, t.diet_type)
 returning id into rid;
 return rid;
end $$;
revoke all on function public.assign_diet_template(uuid,uuid,date,date) from public,anon;
grant execute on function public.assign_diet_template(uuid,uuid,date,date) to authenticated;

create or replace function public.assign_workout_template(
 p_template_id uuid, p_member_id uuid, p_starts_on date default null, p_ends_on date default null
) returns uuid language plpgsql security definer set search_path=public as $$
declare t public.workout_templates%rowtype; m public.members%rowtype; rid uuid;
begin
 select * into t from public.workout_templates
  where id=p_template_id and gym_id=public.current_gym_id();
 if not found then raise exception 'Workout plan not found in this gym.'; end if;
 select * into m from public.members
  where id=p_member_id and gym_id=public.current_gym_id() and deleted_at is null;
 if not found then raise exception 'Member not found in this gym.'; end if;
 if not public.is_owner() and not (public.staff_permission('can_assign_plans')
      and m.trainer_id=public.my_staff_id()) then
  raise exception 'Only the owner or the member''s trainer can assign a workout plan.';
 end if;
 insert into public.workout_plans(member_id,trainer_id,title,details,starts_on,ends_on,gym_id,template_id,days_per_week)
 values(p_member_id, coalesce(public.my_staff_id(), m.trainer_id), t.name, t.details,
        p_starts_on, p_ends_on, public.current_gym_id(), t.id, t.days_per_week)
 returning id into rid;
 return rid;
end $$;
revoke all on function public.assign_workout_template(uuid,uuid,date,date) from public,anon;
grant execute on function public.assign_workout_template(uuid,uuid,date,date) to authenticated;

-- ---------- Membership actions ----------
create or replace function public.upgrade_member_plan(
 p_member_id uuid, p_plan_id uuid, p_paid_amount numeric default 0,
 p_method text default 'Cash', p_gift_days integer default 0
) returns jsonb language plpgsql security definer set search_path=public as $$
declare m public.members%rowtype; p public.plans%rowtype; v_start date; v_expiry date;
        v_tax numeric; v_incentive numeric;
begin
 if not public.is_owner() and not public.staff_permission('members') then
  raise exception 'Members permission is required to upgrade a plan.';
 end if;
 select * into m from public.members
  where id=p_member_id and gym_id=public.current_gym_id() and deleted_at is null for update;
 if not found then raise exception 'Member not found in this gym.'; end if;
 select * into p from public.plans
  where id=p_plan_id and gym_id=public.current_gym_id();
 if not found then raise exception 'Plan not found in this gym.'; end if;
 v_start := greatest(coalesce(m.expiry_date, current_date), current_date);
 v_expiry := v_start + coalesce(p.duration,30) + greatest(coalesce(p_gift_days,0),0);
 update public.members set plan_id=p.id, plan=p.name, category=p.category,
   start_date=v_start, expiry_date=v_expiry, status='Active',
   gift_days=gift_days + greatest(coalesce(p_gift_days,0),0)
 where id=m.id returning * into m;
 insert into public.membership_events(member_id,event_type,plan_id,plan_name,start_date,expiry_date,amount,note,created_by,gym_id)
 values(m.id,'Upgraded',p.id,p.name,v_start,v_expiry,p.price,
        case when coalesce(p_gift_days,0)>0 then p_gift_days||' gift days included' end,
        auth.uid(),public.current_gym_id());
 if coalesce(p_paid_amount,0) > 0 or p.price > 0 then
  v_tax := round(p.price * coalesce(p.tax_rate,0) / 100.0, 2);
  v_incentive := round(coalesce(p_paid_amount,0) * coalesce(p.incentive_percent,0) / 100.0, 2);
  insert into public.payments(member_id,amount,method,paid_on,period_start,period_end,note,
    recorded_by,payment_type,total_fee,due_amount,payment_status,receipt_no,gym_id,
    tax_amount,incentive_amount,sold_by_staff_id,payment_source)
  values(m.id, coalesce(p_paid_amount,0), coalesce(nullif(p_method,''),'Cash'), current_date,
    v_start, v_expiry, 'Plan upgrade: '||p.name, auth.uid(), 'Membership fee', p.price,
    greatest(p.price - coalesce(p_paid_amount,0), 0),
    case when coalesce(p_paid_amount,0)<=0 then 'Pending'
         when p.price - coalesce(p_paid_amount,0) > 0 then 'Partial' else 'Full' end,
    '7DF-R-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,10)),
    public.current_gym_id(), v_tax, v_incentive, public.my_staff_id(), 'Upgrade');
 end if;
 return to_jsonb(m);
end $$;
revoke all on function public.upgrade_member_plan(uuid,uuid,numeric,text,integer) from public,anon;
grant execute on function public.upgrade_member_plan(uuid,uuid,numeric,text,integer) to authenticated;

create or replace function public.gift_member_days(
 p_member_id uuid, p_days integer, p_note text default null
) returns jsonb language plpgsql security definer set search_path=public as $$
declare m public.members%rowtype;
begin
 if not public.is_owner() and not public.staff_permission('members') then
  raise exception 'Members permission is required to gift days.';
 end if;
 if coalesce(p_days,0) <= 0 then raise exception 'Gift days must be positive.'; end if;
 update public.members
    set expiry_date = greatest(coalesce(expiry_date,current_date),current_date) + p_days,
        gift_days = gift_days + p_days
  where id=p_member_id and gym_id=public.current_gym_id() and deleted_at is null
  returning * into m;
 if not found then raise exception 'Member not found in this gym.'; end if;
 insert into public.membership_events(member_id,event_type,plan_id,plan_name,start_date,expiry_date,note,created_by,gym_id)
 values(m.id,'Gift days',m.plan_id,m.plan,current_date,m.expiry_date,
        p_days||' gift days'||coalesce(': '||nullif(trim(p_note),''),''),auth.uid(),public.current_gym_id());
 return to_jsonb(m);
end $$;
revoke all on function public.gift_member_days(uuid,integer,text) from public,anon;
grant execute on function public.gift_member_days(uuid,integer,text) to authenticated;

create or replace function public.set_member_blocked(
 p_member_id uuid, p_blocked boolean, p_reason text default null
) returns jsonb language plpgsql security definer set search_path=public as $$
declare m public.members%rowtype;
begin
 if not public.is_owner() and not public.staff_permission('members') then
  raise exception 'Members permission is required.';
 end if;
 update public.members set is_blocked=p_blocked,
   blocked_reason=case when p_blocked then nullif(trim(coalesce(p_reason,'')),'') else null end
 where id=p_member_id and gym_id=public.current_gym_id() and deleted_at is null
 returning * into m;
 if not found then raise exception 'Member not found in this gym.'; end if;
 insert into public.membership_events(member_id,event_type,plan_id,plan_name,note,created_by,gym_id)
 values(m.id, case when p_blocked then 'Blocked' else 'Unblocked' end, m.plan_id, m.plan,
        nullif(trim(coalesce(p_reason,'')),''), auth.uid(), public.current_gym_id());
 return to_jsonb(m);
end $$;
revoke all on function public.set_member_blocked(uuid,boolean,text) from public,anon;
grant execute on function public.set_member_blocked(uuid,boolean,text) to authenticated;

create or replace function public.soft_delete_member(p_member_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare m public.members%rowtype;
begin
 if not public.is_owner() then raise exception 'Only the owner can delete a membership.'; end if;
 update public.members set deleted_at=now(), status='Inactive'
 where id=p_member_id and gym_id=public.current_gym_id() and deleted_at is null
 returning * into m;
 if not found then raise exception 'Member not found in this gym.'; end if;
 insert into public.membership_events(member_id,event_type,plan_id,plan_name,created_by,gym_id)
 values(m.id,'Deleted',m.plan_id,m.plan,auth.uid(),public.current_gym_id());
 return to_jsonb(m);
end $$;
revoke all on function public.soft_delete_member(uuid) from public,anon;
grant execute on function public.soft_delete_member(uuid) to authenticated;

create or replace function public.restore_member(p_member_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare m public.members%rowtype;
begin
 if not public.is_owner() then raise exception 'Only the owner can restore a membership.'; end if;
 update public.members set deleted_at=null,
   status=case when expiry_date is not null and expiry_date < current_date then 'Expired' else 'Active' end
 where id=p_member_id and gym_id=public.current_gym_id() and deleted_at is not null
 returning * into m;
 if not found then raise exception 'Deleted member not found in this gym.'; end if;
 insert into public.membership_events(member_id,event_type,plan_id,plan_name,created_by,gym_id)
 values(m.id,'Restored',m.plan_id,m.plan,auth.uid(),public.current_gym_id());
 return to_jsonb(m);
end $$;
revoke all on function public.restore_member(uuid) from public,anon;
grant execute on function public.restore_member(uuid) to authenticated;

-- ---------- Enquiry bulk upload ----------
create or replace function public.bulk_import_enquiries(p_rows jsonb)
returns jsonb language plpgsql security definer set search_path=public as $$
declare r jsonb; v_added integer:=0; v_skipped integer:=0; v_phone text;
begin
 if not public.is_owner() and not public.staff_permission('leads') then
  raise exception 'Enquiries permission is required.';
 end if;
 if jsonb_typeof(p_rows) is distinct from 'array' then raise exception 'Rows must be a list.'; end if;
 for r in select value from jsonb_array_elements(p_rows) loop
  v_phone := nullif(trim(coalesce(r->>'phone','')),'');
  if nullif(trim(coalesce(r->>'name','')),'') is null or v_phone is null
     or exists(select 1 from public.leads
                where gym_id=public.current_gym_id()
                  and regexp_replace(phone,'\D','','g') = regexp_replace(v_phone,'\D','','g')) then
   v_skipped := v_skipped + 1; continue;
  end if;
  insert into public.leads(name,phone,email,interest,source,status,category,follow_up_date,message,gym_id)
  values(trim(r->>'name'), v_phone, nullif(trim(coalesce(r->>'email','')),''),
         nullif(trim(coalesce(r->>'interest','')),''),
         coalesce(nullif(trim(coalesce(r->>'source','')),''),'Bulk upload'),
         'New', nullif(trim(coalesce(r->>'category','')),''),
         nullif(r->>'follow_up_date','')::date,
         nullif(trim(coalesce(r->>'message','')),''), public.current_gym_id());
  v_added := v_added + 1;
 end loop;
 return jsonb_build_object('added',v_added,'skipped',v_skipped);
end $$;
revoke all on function public.bulk_import_enquiries(jsonb) from public,anon;
grant execute on function public.bulk_import_enquiries(jsonb) to authenticated;

-- ---------- Inventory purchase (stock-in) ----------
create or replace function public.record_inventory_purchase(
 p_item_id uuid, p_supplier text, p_quantity integer, p_unit_cost numeric,
 p_purchased_on date default null, p_note text default null
) returns jsonb language plpgsql security definer set search_path=public as $$
declare it public.inventory_items%rowtype; pur public.inventory_purchases%rowtype;
begin
 if not public.is_owner() and not public.staff_permission('can_use_pos') then
  raise exception 'Store permission is required.';
 end if;
 if coalesce(p_quantity,0) <= 0 then raise exception 'Quantity must be positive.'; end if;
 select * into it from public.inventory_items
  where id=p_item_id and gym_id=public.current_gym_id() for update;
 if not found then raise exception 'Product not found in this gym.'; end if;
 insert into public.inventory_purchases(item_id,supplier,quantity,unit_cost,total,purchased_on,note,created_by,gym_id)
 values(p_item_id, nullif(trim(coalesce(p_supplier,'')),''), p_quantity,
        coalesce(p_unit_cost,0), p_quantity*coalesce(p_unit_cost,0),
        coalesce(p_purchased_on,current_date), nullif(trim(coalesce(p_note,'')),''),
        auth.uid(), public.current_gym_id())
 returning * into pur;
 update public.inventory_items
    set stock_qty=stock_qty+p_quantity,
        purchase_price=case when coalesce(p_unit_cost,0)>0 then p_unit_cost else purchase_price end,
        updated_at=now()
  where id=p_item_id;
 return to_jsonb(pur);
end $$;
revoke all on function public.record_inventory_purchase(uuid,text,integer,numeric,date,text) from public,anon;
grant execute on function public.record_inventory_purchase(uuid,text,integer,numeric,date,text) to authenticated;

-- ---------- Gym attendance QR ----------
create or replace function public.ensure_attendance_token()
returns text language plpgsql security definer set search_path=public as $$
declare v_token text;
begin
 if not public.is_owner() then raise exception 'Only the owner can view the attendance token.'; end if;
 select attendance_token into v_token from public.settings
  where gym_id=public.current_gym_id() limit 1;
 if v_token is null then
  v_token := '7DF-ATT-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,10));
  update public.settings set attendance_token=v_token where gym_id=public.current_gym_id();
  if not found then
   insert into public.settings(gym_id,attendance_token) values(public.current_gym_id(),v_token);
  end if;
 end if;
 return v_token;
end $$;
revoke all on function public.ensure_attendance_token() from public,anon;
grant execute on function public.ensure_attendance_token() to authenticated;

create or replace function public.checkin_with_gym_token(p_token text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare mid uuid:=public.my_member_id(); m public.members%rowtype; att public.attendance%rowtype;
begin
 if public.current_app_role()<>'member' or mid is null then
  raise exception 'Only a linked member can scan the gym attendance QR.';
 end if;
 if not exists(select 1 from public.settings
                where gym_id=public.current_gym_id()
                  and attendance_token = trim(coalesce(p_token,''))) then
  raise exception 'This QR code does not belong to your gym.';
 end if;
 select * into m from public.members where id=mid;
 if m.is_blocked or m.deleted_at is not null then raise exception 'Your membership is blocked. Please contact the front desk.'; end if;
 if m.status<>'Active' or (m.expiry_date is not null and m.expiry_date < current_date) then
  raise exception 'Your membership is not active. Please contact the front desk.';
 end if;
 select * into att from public.attendance where member_id=mid and checkin_date=current_date;
 if found then
  if att.checked_out_at is null then
   update public.attendance set checked_out_at=now() where id=att.id returning * into att;
   return to_jsonb(att) || jsonb_build_object('action','checked_out');
  end if;
  raise exception 'Attendance already completed today.';
 end if;
 insert into public.attendance(member_id,checkin_date,source,recorded_by,gym_id)
 values(mid,current_date,'Gym QR',auth.uid(),public.current_gym_id())
 returning * into att;
 return to_jsonb(att) || jsonb_build_object('action','checked_in');
end $$;
revoke all on function public.checkin_with_gym_token(text) from public,anon;
grant execute on function public.checkin_with_gym_token(text) to authenticated;

-- ---------- Gym-scope hardening of existing RPCs ----------
create or replace function public.book_class(p_class_id uuid, p_date date)
returns uuid language plpgsql security definer set search_path=public as $$
declare mid uuid:=public.my_member_id(); cap integer; booked integer; bid uuid; m public.members%rowtype;
begin
  if mid is null then raise exception 'No member record linked to this login'; end if;
  select * into m from public.members where id=mid;
  if m.is_blocked or m.deleted_at is not null then raise exception 'Your membership is blocked. Please contact the front desk.'; end if;
  select capacity into cap from public.classes
   where id=p_class_id and is_active and gym_id=public.current_gym_id();
  if not found then raise exception 'Class not found'; end if;
  select count(*) into booked from public.class_bookings
    where class_id=p_class_id and booking_date=p_date and status='Booked'
      and gym_id=public.current_gym_id();
  if cap is not null and booked>=cap then raise exception 'Class is full'; end if;
  insert into public.class_bookings(class_id,member_id,booking_date,gym_id)
    values(p_class_id,mid,p_date,public.current_gym_id())
    on conflict(class_id,member_id,booking_date) do update set status='Booked'
    returning id into bid;
  return bid;
end $$;
revoke all on function public.book_class(uuid,date) from public,anon;
grant execute on function public.book_class(uuid,date) to authenticated;

-- Staff may book a member into a class from Manage Booking.
create or replace function public.book_class_for_member(p_class_id uuid, p_member_id uuid, p_date date)
returns uuid language plpgsql security definer set search_path=public as $$
declare cap integer; booked integer; bid uuid;
begin
  if not public.is_owner() and not public.staff_permission('classes') then
    raise exception 'Classes permission is required.';
  end if;
  if not exists(select 1 from public.members
                 where id=p_member_id and gym_id=public.current_gym_id() and deleted_at is null) then
    raise exception 'Member not found in this gym.';
  end if;
  select capacity into cap from public.classes
   where id=p_class_id and is_active and gym_id=public.current_gym_id();
  if not found then raise exception 'Class not found'; end if;
  select count(*) into booked from public.class_bookings
    where class_id=p_class_id and booking_date=p_date and status='Booked'
      and gym_id=public.current_gym_id();
  if cap is not null and booked>=cap then raise exception 'Class is full'; end if;
  insert into public.class_bookings(class_id,member_id,booking_date,gym_id)
    values(p_class_id,p_member_id,p_date,public.current_gym_id())
    on conflict(class_id,member_id,booking_date) do update set status='Booked'
    returning id into bid;
  return bid;
end $$;
revoke all on function public.book_class_for_member(uuid,uuid,date) from public,anon;
grant execute on function public.book_class_for_member(uuid,uuid,date) to authenticated;

create or replace function public.attendance_toggle(
 p_member_id uuid, p_source text default 'Manual',
 p_checkin_date date default current_date, p_allow_override boolean default false
) returns jsonb language plpgsql security definer set search_path=public as $$
declare v_role text; v_member public.members%rowtype; v_att public.attendance%rowtype;
        v_is_staff boolean; v_is_self boolean;
begin
  if auth.uid() is null then raise exception 'Please sign in first.'; end if;
  v_role := public.current_app_role();
  v_is_staff := v_role in ('owner','staff','super_admin');
  v_is_self := p_member_id = public.my_member_id();
  if not v_is_staff and not (v_role='member' and v_is_self and p_source='Self') then
    raise exception 'You are not allowed to record attendance for this member.';
  end if;
  if v_role='staff' and not public.staff_permission('attendance') then
    raise exception 'Your account does not have attendance permission.';
  end if;
  if p_source not in ('Manual','QR','Self','Gym QR') then raise exception 'Invalid attendance source.'; end if;
  if v_role='member' and p_source<>'Self' then raise exception 'Members can only record their own attendance.'; end if;
  select * into v_member from public.members
   where id=p_member_id and gym_id=public.current_gym_id() for update;
  if not found then raise exception 'Member not found in this gym.'; end if;
  select * into v_att from public.attendance
   where member_id=p_member_id and checkin_date=p_checkin_date
     and gym_id=public.current_gym_id() for update;
  if found then
    if v_att.checked_out_at is null then
      update public.attendance set checked_out_at=now() where id=v_att.id returning * into v_att;
      return to_jsonb(v_att) || jsonb_build_object('action','checked_out');
    end if;
    raise exception 'Attendance for this member is already completed today.';
  end if;
  if (v_member.is_blocked or v_member.deleted_at is not null)
     and not (v_is_staff and p_allow_override) then
    raise exception 'Membership is blocked or deleted. Owner/staff must confirm an override.';
  end if;
  if (v_member.status <> 'Active' or (v_member.expiry_date is not null and v_member.expiry_date < p_checkin_date))
     and not (v_is_staff and p_allow_override) then
    raise exception 'Membership is inactive or expired. Owner/staff must confirm an override.';
  end if;
  insert into public.attendance(member_id,checkin_date,source,recorded_by,gym_id)
  values(p_member_id,p_checkin_date,p_source,auth.uid(),public.current_gym_id())
  returning * into v_att;
  return to_jsonb(v_att) || jsonb_build_object('action','checked_in');
exception when unique_violation then
  raise exception 'Attendance already exists for this member and date. Refresh and try again.';
end $$;
revoke all on function public.attendance_toggle(uuid,text,date,boolean) from public,anon;
grant execute on function public.attendance_toggle(uuid,text,date,boolean) to authenticated;

create or replace function public.record_pos_sale(
 p_items jsonb, p_payment_method text default 'Cash',
 p_member_id uuid default null, p_discount numeric default 0
) returns jsonb language plpgsql security definer set search_path=public as $$
declare v_line jsonb; v_item public.inventory_items%rowtype; v_qty integer;
        v_subtotal numeric:=0; v_sale_id uuid; v_invoice text;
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
  if p_member_id is not null and not exists(
       select 1 from public.members
        where id=p_member_id and gym_id=public.current_gym_id()) then
    raise exception 'Member not found in this gym';
  end if;
  for v_line in select value from jsonb_array_elements(p_items) loop
    v_qty:=coalesce((v_line->>'quantity')::integer,0);
    if v_qty<=0 then raise exception 'Product quantity must be at least one'; end if;
    select * into v_item from public.inventory_items
      where id=(v_line->>'item_id')::uuid and is_active
        and gym_id=public.current_gym_id() for update;
    if not found then raise exception 'A selected product is unavailable'; end if;
    if v_item.stock_qty<v_qty then
      raise exception 'Insufficient stock for % (available %)',v_item.name,v_item.stock_qty;
    end if;
    v_subtotal:=v_subtotal+(v_item.selling_price*v_qty);
  end loop;
  if v_discount>v_subtotal then raise exception 'Discount cannot exceed subtotal'; end if;
  v_invoice:='7DF-POS-'||to_char(now(),'YYMMDD')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,6));
  insert into public.pos_sales(invoice_no,member_id,sold_by,subtotal,discount,total,payment_method,gym_id)
    values(v_invoice,p_member_id,auth.uid(),v_subtotal,v_discount,v_subtotal-v_discount,
           p_payment_method,public.current_gym_id())
    returning id into v_sale_id;
  for v_line in select value from jsonb_array_elements(p_items) loop
    v_qty:=(v_line->>'quantity')::integer;
    select * into v_item from public.inventory_items
      where id=(v_line->>'item_id')::uuid and gym_id=public.current_gym_id() for update;
    update public.inventory_items set stock_qty=stock_qty-v_qty,updated_at=now() where id=v_item.id;
    insert into public.pos_sale_items(sale_id,inventory_item_id,item_name,quantity,unit_price,line_total,gym_id)
      values(v_sale_id,v_item.id,v_item.name,v_qty,v_item.selling_price,
             v_item.selling_price*v_qty,public.current_gym_id());
  end loop;
  return jsonb_build_object('sale_id',v_sale_id,'invoice_no',v_invoice,'subtotal',v_subtotal,
    'discount',v_discount,'total',v_subtotal-v_discount,'payment_method',p_payment_method);
end $$;
revoke all on function public.record_pos_sale(jsonb,text,uuid,numeric) from public,anon;
grant execute on function public.record_pos_sale(jsonb,text,uuid,numeric) to authenticated;

-- Members may add/delete their own progress photos.
drop policy if exists photos_member_write on public.progress_photos;
create policy photos_member_write on public.progress_photos for all to authenticated
  using (member_id = public.my_member_id() and gym_id = public.current_gym_id())
  with check (member_id = public.my_member_id() and gym_id = public.current_gym_id());

-- Feedback: member submit must return the inserted row (own-row select).
alter table public.feedback add column if not exists created_by uuid;
drop policy if exists feedback_member_insert on public.feedback;
create policy feedback_member_insert on public.feedback for insert to authenticated
  with check (gym_id = public.current_gym_id()
              and (created_by is null or created_by = auth.uid()));
drop policy if exists feedback_own_read on public.feedback;
create policy feedback_own_read on public.feedback for select to authenticated
  using (created_by = auth.uid() and gym_id = public.current_gym_id());
