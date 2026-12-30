-- Run after migrations 001 and 002 in a disposable test database.
begin;
select plan(3);

select is(
  (select count(*)::bigint
   from pg_constraint
   where contype='f'
     and connamespace='public'::regnamespace
     and conname like '%_same_gym_fkey'),
  27::bigint,
  'all 27 gym-owned foreign keys are tenant-composite'
);

select is(
  (select count(*)::bigint
   from pg_indexes
   where schemaname='public'
     and indexname like '%_gym_id_id_uidx'),
  26::bigint,
  'all 26 gym-owned tables have a unique (gym_id, id) key'
);

select ok(
  not exists (
    select 1
    from pg_constraint
    where contype='f'
      and connamespace='public'::regnamespace
      and conname in (
        'attendance_member_id_fkey',
        'biometric_devices_branch_id_fkey',
        'body_measurements_member_id_fkey',
        'class_bookings_class_id_fkey',
        'class_bookings_member_id_fkey',
        'classes_trainer_id_fkey',
        'diet_plans_member_id_fkey',
        'diet_plans_trainer_id_fkey',
        'leads_assigned_to_fkey',
        'member_freeze_requests_member_id_fkey',
        'members_branch_id_fkey',
        'members_plan_id_fkey',
        'members_trainer_id_fkey',
        'membership_events_member_id_fkey',
        'membership_events_plan_id_fkey',
        'notifications_member_id_fkey',
        'payments_member_id_fkey',
        'pos_sale_items_inventory_item_id_fkey',
        'pos_sale_items_sale_id_fkey',
        'pos_sales_member_id_fkey',
        'progress_photos_member_id_fkey',
        'salary_payments_staff_id_fkey',
        'staff_branch_id_fkey',
        'staff_attendance_staff_id_fkey',
        'tasks_assigned_to_fkey',
        'workout_plans_member_id_fkey',
        'workout_plans_trainer_id_fkey'
      )
  ),
  'no old single-column gym-owned foreign keys remain'
);

select * from finish();
rollback;
