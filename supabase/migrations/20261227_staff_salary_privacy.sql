-- Keep salary values out of direct Staff table reads.
-- Owner UI receives the complete staff rows through an owner-checked RPC.
create or replace view public.staff_self as
select
 id,name,phone,email,role,is_trainer,specialty,bio,is_public,status,photo_url,
 date_of_birth,joining_date,address,emergency_name,emergency_phone,
 case when public.staff_permission('can_view_salary') then salary else null end as salary,
 salary_day,permissions,branch_id,username,website_sort,user_id,created_at
from public.staff
where user_id=auth.uid();

create or replace function public.owner_list_staff()
returns setof public.staff
language sql stable security definer set search_path=public
as $$
 select s.* from public.staff s
 where public.is_owner()
 order by s.created_at asc;
$$;
revoke all on function public.owner_list_staff() from public,anon;
grant execute on function public.owner_list_staff() to authenticated;

-- Authenticated clients may update rows only through the existing owner RLS
-- policies, but cannot select the salary column directly.
revoke select on public.staff from authenticated;
grant select(id) on public.staff to authenticated;
grant select on public.staff_self,public.staff_directory to authenticated;

-- The owner RPC is the only client-facing path to complete payroll-bearing
-- staff rows. Staff sees its own safe profile view and no other salary values.
