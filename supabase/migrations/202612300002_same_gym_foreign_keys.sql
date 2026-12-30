-- Migration 002: enforce same-gym relationships.
-- Depends on 202612300001_multi_gym_foundation.sql.
-- This migration is intentionally additive to tenant integrity. It does NOT
-- replace RLS policies or enable onboarding of additional gyms.

begin;

-- Composite referenced keys let foreign keys prove that both records belong
-- to the same gym, rather than merely matching a globally unique UUID.
do $$
declare
  t text;
begin
  foreach t in array array[
    'attendance','biometric_devices','body_measurements','branches',
    'class_bookings','classes','diet_plans','expenses','inventory_items',
    'leads','member_freeze_requests','members','membership_events',
    'notices','notifications','payments','plans','pos_sale_items',
    'pos_sales','progress_photos','salary_payments','settings','staff',
    'staff_attendance','tasks','workout_plans'
  ]
  loop
    execute format(
      'create unique index if not exists %I on public.%I (gym_id, id)',
      t || '_gym_id_id_uidx', t
    );
  end loop;
end $$;

-- Replace only gym-owned foreign keys. References to auth.users are purposely
-- left unchanged because user identity is global across the SaaS platform.
do $$
declare
  r record;
  new_constraint text;
begin
  for r in
    select * from (values
      ('attendance','attendance_member_id_fkey','members','member_id','cascade'),
      ('biometric_devices','biometric_devices_branch_id_fkey','branches','branch_id','set null'),
      ('body_measurements','body_measurements_member_id_fkey','members','member_id','cascade'),
      ('class_bookings','class_bookings_class_id_fkey','classes','class_id','cascade'),
      ('class_bookings','class_bookings_member_id_fkey','members','member_id','cascade'),
      ('classes','classes_trainer_id_fkey','staff','trainer_id','set null'),
      ('diet_plans','diet_plans_member_id_fkey','members','member_id','cascade'),
      ('diet_plans','diet_plans_trainer_id_fkey','staff','trainer_id','set null'),
      ('leads','leads_assigned_to_fkey','staff','assigned_to','set null'),
      ('member_freeze_requests','member_freeze_requests_member_id_fkey','members','member_id','cascade'),
      ('members','members_branch_id_fkey','branches','branch_id','set null'),
      ('members','members_plan_id_fkey','plans','plan_id','set null'),
      ('members','members_trainer_id_fkey','staff','trainer_id','set null'),
      ('membership_events','membership_events_member_id_fkey','members','member_id','cascade'),
      ('membership_events','membership_events_plan_id_fkey','plans','plan_id','set null'),
      ('notifications','notifications_member_id_fkey','members','member_id','cascade'),
      ('payments','payments_member_id_fkey','members','member_id','cascade'),
      ('pos_sale_items','pos_sale_items_inventory_item_id_fkey','inventory_items','inventory_item_id','set null'),
      ('pos_sale_items','pos_sale_items_sale_id_fkey','pos_sales','sale_id','cascade'),
      ('pos_sales','pos_sales_member_id_fkey','members','member_id','set null'),
      ('progress_photos','progress_photos_member_id_fkey','members','member_id','cascade'),
      ('salary_payments','salary_payments_staff_id_fkey','staff','staff_id','cascade'),
      ('staff','staff_branch_id_fkey','branches','branch_id','set null'),
      ('staff_attendance','staff_attendance_staff_id_fkey','staff','staff_id','cascade'),
      ('tasks','tasks_assigned_to_fkey','staff','assigned_to','set null'),
      ('workout_plans','workout_plans_member_id_fkey','members','member_id','cascade'),
      ('workout_plans','workout_plans_trainer_id_fkey','staff','trainer_id','set null')
    ) as x(child_table, old_constraint, parent_table, child_column, delete_action)
  loop
    new_constraint := r.child_table || '_' || r.child_column || '_same_gym_fkey';

    execute format(
      'alter table public.%I drop constraint if exists %I',
      r.child_table, r.old_constraint
    );

    if r.delete_action = 'cascade' then
      execute format(
        'alter table public.%I add constraint %I foreign key (gym_id, %I) references public.%I (gym_id, id) on delete cascade',
        r.child_table, new_constraint, r.child_column, r.parent_table
      );
    else
      execute format(
        'alter table public.%I add constraint %I foreign key (gym_id, %I) references public.%I (gym_id, id) on delete set null (%I)',
        r.child_table, new_constraint, r.child_column, r.parent_table, r.child_column
      );
    end if;
  end loop;
end $$;

commit;

-- Follow-up requirements before this SaaS is considered tenant-safe:
-- 1. Replace every existing business-table RLS policy with gym-aware policies.
-- 2. Scope every SECURITY DEFINER RPC and every view to a gym.
-- 3. Add tenant-aware storage paths/policies.
-- 4. Add selected-gym context to the app and include gym_id on every query/write.
-- 5. Prove cross-gym denial with automated tests.
