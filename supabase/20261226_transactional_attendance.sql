-- 7 Days Fitness: transactional attendance actions.
-- Run once in Supabase SQL Editor after this file is committed.
create or replace function public.attendance_toggle(
  p_member_id uuid,
  p_source text default 'Manual',
  p_checkin_date date default current_date,
  p_allow_override boolean default false
) returns jsonb
language plpgsql set search_path=public
as $$
declare
  v_role text;
  v_member public.members%rowtype;
  v_att public.attendance%rowtype;
  v_is_staff boolean;
  v_is_self boolean;
begin
  if auth.uid() is null then raise exception 'Please sign in first.'; end if;
  v_role := public.current_app_role();
  v_is_staff := v_role in ('owner','staff');
  v_is_self := p_member_id = public.my_member_id();

  if not v_is_staff and not (v_role='member' and v_is_self and p_source='Self') then
    raise exception 'You are not allowed to record attendance for this member.';
  end if;
  if v_is_staff and not public.staff_permission('attendance') then
    raise exception 'Your account does not have attendance permission.';
  end if;
  if p_source not in ('Manual','QR','Self') then raise exception 'Invalid attendance source.'; end if;
  if v_role='member' and p_source<>'Self' then raise exception 'Members can only record their own attendance.'; end if;

  select * into v_member from public.members where id=p_member_id for update;
  if not found then raise exception 'Member not found.'; end if;

  select * into v_att from public.attendance
   where member_id=p_member_id and checkin_date=p_checkin_date for update;
  if found then
    if v_att.checked_out_at is null then
      update public.attendance set checked_out_at=now()
       where id=v_att.id returning * into v_att;
      return to_jsonb(v_att) || jsonb_build_object('action','checked_out');
    end if;
    raise exception 'Attendance for this member is already completed today.';
  end if;

  if (v_member.status <> 'Active' or (v_member.expiry_date is not null and v_member.expiry_date < p_checkin_date))
     and not (v_is_staff and p_allow_override) then
    raise exception 'Membership is inactive or expired. Owner/staff must confirm an override.';
  end if;
  if v_member.status='Frozen' and not (v_is_staff and p_allow_override) then
    raise exception 'Membership is frozen. Owner/staff must confirm an override.';
  end if;

  insert into public.attendance(member_id,checkin_date,source,recorded_by)
  values(p_member_id,p_checkin_date,p_source,auth.uid()) returning * into v_att;
  return to_jsonb(v_att) || jsonb_build_object('action','checked_in');
exception when unique_violation then
  raise exception 'Attendance already exists for this member and date. Refresh and try again.';
end;
$$;
revoke all on function public.attendance_toggle(uuid,text,date,boolean) from public, anon;
grant execute on function public.attendance_toggle(uuid,text,date,boolean) to authenticated;

-- Members may close their own same-day attendance session; RLS keeps this scoped.
drop policy if exists attendance_member_own_update on public.attendance;
create policy attendance_member_own_update on public.attendance
  for update to authenticated
  using(member_id=public.my_member_id())
  with check(member_id=public.my_member_id());
