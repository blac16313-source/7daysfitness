-- 7DaysFitness operations, financial privacy and trainer permissions
-- Safe additive migration. Existing owner data and Google login remain unchanged.

create or replace function public.staff_permission(p text)
returns boolean
language sql stable security definer set search_path=public
as $$
  select public.is_owner() or exists (
    select 1
    from public.staff s
    where s.user_id=auth.uid()
      and coalesce((
        select bool_or(coalesce((s.permissions->>k)::boolean,false))
        from unnest(case p
          when 'can_manage_enquiries' then array['can_manage_enquiries','leads']
          when 'leads' then array['can_manage_enquiries','leads']
          when 'can_manage_members' then array['can_manage_members','members']
          when 'members' then array['can_manage_members','members']
          when 'can_collect_fees' then array['can_collect_fees','payments']
          when 'payments' then array['can_collect_fees','payments']
          when 'can_scan_attendance' then array['can_scan_attendance','attendance']
          when 'attendance' then array['can_scan_attendance','attendance']
          when 'can_assign_plans' then array['can_assign_plans','plans']
          when 'plans' then array['can_assign_plans','plans']
          when 'can_use_pos' then array['can_use_pos','pos']
          when 'pos' then array['can_use_pos','pos']
          when 'can_view_financials' then array['can_view_financials','reports']
          when 'reports' then array['can_view_financials','reports']
          when 'can_view_salary' then array['can_view_salary']
          else array[p]
        end) k
      ),false)
  );
$$;

create or replace function public.staff_can_any(ps text[])
returns boolean
language sql stable security definer set search_path=public
as $$
  select public.is_owner() or exists (
    select 1 from unnest(coalesce(ps,array[]::text[])) k
    where public.staff_permission(k)
  );
$$;

-- Sensitive financial visibility: fee collection grants access only to the
-- records the staff member personally recorded. Full ledger/P&L is a separate
-- owner-controlled permission.
drop policy if exists payments_staff on public.payments;
create policy payments_staff on public.payments for select to authenticated
using (
  public.is_owner()
  or public.staff_permission('can_view_financials')
  or (public.staff_permission('can_collect_fees') and recorded_by=auth.uid())
);
drop policy if exists payments_staff_insert on public.payments;
create policy payments_staff_insert on public.payments for insert to authenticated
with check (public.staff_permission('can_collect_fees') and recorded_by=auth.uid());
drop policy if exists payments_staff_update on public.payments;
create policy payments_staff_update on public.payments for update to authenticated
using (public.staff_permission('can_view_financials') or (public.staff_permission('can_collect_fees') and recorded_by=auth.uid()))
with check (public.staff_permission('can_view_financials') or (public.staff_permission('can_collect_fees') and recorded_by=auth.uid()));

-- Payroll is hidden from staff by default. An owner may explicitly grant
-- can_view_salary; even then a staff member can only see their own payslips.
drop policy if exists salary_own_read on public.salary_payments;
create policy salary_own_read on public.salary_payments for select to authenticated
using (public.staff_permission('can_view_salary') and staff_id=public.my_staff_id());

-- Trainers may access training data only for members assigned to them.
drop policy if exists workout_member_own on public.workout_plans;
create policy workout_member_own on public.workout_plans for select to authenticated
using (
  member_id=public.my_member_id()
  or (public.staff_permission('can_assign_plans') and exists(
    select 1 from public.members m where m.id=workout_plans.member_id and m.trainer_id=public.my_staff_id()
  ))
);
drop policy if exists workout_trainer_write on public.workout_plans;
create policy workout_trainer_write on public.workout_plans for all to authenticated
using (public.staff_permission('can_assign_plans') and exists(
  select 1 from public.members m where m.id=workout_plans.member_id and m.trainer_id=public.my_staff_id()
))
with check (public.staff_permission('can_assign_plans') and trainer_id=public.my_staff_id() and exists(
  select 1 from public.members m where m.id=workout_plans.member_id and m.trainer_id=public.my_staff_id()
));

drop policy if exists diet_member_own on public.diet_plans;
create policy diet_member_own on public.diet_plans for select to authenticated
using (
  member_id=public.my_member_id()
  or (public.staff_permission('can_assign_plans') and exists(
    select 1 from public.members m where m.id=diet_plans.member_id and m.trainer_id=public.my_staff_id()
  ))
);
drop policy if exists diet_trainer_write on public.diet_plans;
create policy diet_trainer_write on public.diet_plans for all to authenticated
using (public.staff_permission('can_assign_plans') and exists(
  select 1 from public.members m where m.id=diet_plans.member_id and m.trainer_id=public.my_staff_id()
))
with check (public.staff_permission('can_assign_plans') and trainer_id=public.my_staff_id() and exists(
  select 1 from public.members m where m.id=diet_plans.member_id and m.trainer_id=public.my_staff_id()
));

drop policy if exists measurements_member_own on public.body_measurements;
create policy measurements_member_own on public.body_measurements for select to authenticated
using (
  member_id=public.my_member_id()
  or (public.staff_permission('can_assign_plans') and exists(
    select 1 from public.members m where m.id=body_measurements.member_id and m.trainer_id=public.my_staff_id()
  ))
);
drop policy if exists measurements_trainer_write on public.body_measurements;
create policy measurements_trainer_write on public.body_measurements for all to authenticated
using (public.staff_permission('can_assign_plans') and exists(
  select 1 from public.members m where m.id=body_measurements.member_id and m.trainer_id=public.my_staff_id()
))
with check (public.staff_permission('can_assign_plans') and exists(
  select 1 from public.members m where m.id=body_measurements.member_id and m.trainer_id=public.my_staff_id()
));

drop policy if exists photos_member_own on public.progress_photos;
create policy photos_member_own on public.progress_photos for select to authenticated
using (
  member_id=public.my_member_id()
  or (public.staff_permission('can_assign_plans') and exists(
    select 1 from public.members m where m.id=progress_photos.member_id and m.trainer_id=public.my_staff_id()
  ))
);
drop policy if exists photos_trainer_write on public.progress_photos;
create policy photos_trainer_write on public.progress_photos for all to authenticated
using (public.staff_permission('can_assign_plans') and exists(
  select 1 from public.members m where m.id=progress_photos.member_id and m.trainer_id=public.my_staff_id()
))
with check (public.staff_permission('can_assign_plans') and exists(
  select 1 from public.members m where m.id=progress_photos.member_id and m.trainer_id=public.my_staff_id()
));

-- Operating expenses: owner manages records; explicitly authorised finance
-- staff can read them for reporting, but cannot alter the ledger.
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
alter table public.expenses enable row level security;
drop policy if exists expenses_owner_all on public.expenses;
create policy expenses_owner_all on public.expenses for all to authenticated
using(public.is_owner()) with check(public.is_owner());
drop policy if exists expenses_finance_read on public.expenses;
create policy expenses_finance_read on public.expenses for select to authenticated
using(public.staff_permission('can_view_financials'));
grant select,insert,update,delete on public.expenses to authenticated;

-- Inventory and point-of-sale.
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
alter table public.inventory_items enable row level security;
alter table public.pos_sales enable row level security;
alter table public.pos_sale_items enable row level security;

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

create or replace function public.record_pos_sale(
  p_items jsonb,
  p_payment_method text default 'Cash',
  p_member_id uuid default null,
  p_discount numeric default 0
) returns jsonb
language plpgsql security definer set search_path=public
as $$
declare
  v_line jsonb;
  v_item public.inventory_items%rowtype;
  v_qty integer;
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
  if p_member_id is not null and not exists(select 1 from public.members where id=p_member_id) then
    raise exception 'Member not found';
  end if;

  -- Lock and validate every requested SKU before changing stock.
  for v_line in select value from jsonb_array_elements(p_items)
  loop
    v_qty:=coalesce((v_line->>'quantity')::integer,0);
    if v_qty<=0 then raise exception 'Product quantity must be at least one'; end if;
    select * into v_item from public.inventory_items
      where id=(v_line->>'item_id')::uuid and is_active for update;
    if not found then raise exception 'A selected product is unavailable'; end if;
    if v_item.stock_qty<v_qty then raise exception 'Insufficient stock for % (available %)',v_item.name,v_item.stock_qty; end if;
    v_subtotal:=v_subtotal+(v_item.selling_price*v_qty);
  end loop;
  if v_discount>v_subtotal then raise exception 'Discount cannot exceed subtotal'; end if;

  v_invoice:='7DF-POS-'||to_char(now(),'YYMMDD')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,6));
  insert into public.pos_sales(invoice_no,member_id,sold_by,subtotal,discount,total,payment_method)
    values(v_invoice,p_member_id,auth.uid(),v_subtotal,v_discount,v_subtotal-v_discount,p_payment_method)
    returning id into v_sale_id;

  for v_line in select value from jsonb_array_elements(p_items)
  loop
    v_qty:=(v_line->>'quantity')::integer;
    select * into v_item from public.inventory_items
      where id=(v_line->>'item_id')::uuid for update;
    update public.inventory_items set stock_qty=stock_qty-v_qty,updated_at=now() where id=v_item.id;
    insert into public.pos_sale_items(sale_id,inventory_item_id,item_name,quantity,unit_price,line_total)
      values(v_sale_id,v_item.id,v_item.name,v_qty,v_item.selling_price,v_item.selling_price*v_qty);
  end loop;
  return jsonb_build_object('sale_id',v_sale_id,'invoice_no',v_invoice,'subtotal',v_subtotal,
    'discount',v_discount,'total',v_subtotal-v_discount,'payment_method',p_payment_method);
end;
$$;
revoke all on function public.record_pos_sale(jsonb,text,uuid,numeric) from public,anon;
grant execute on function public.record_pos_sale(jsonb,text,uuid,numeric) to authenticated;

-- Staff can read/write their own shift sales only; the function above performs
-- stock changes atomically and does not expose inventory write privileges.
grant select,insert,update,delete on public.inventory_items,public.pos_sales,public.pos_sale_items to authenticated;

-- Restrict SECURITY DEFINER helper invocation from anonymous sessions.
revoke all on function public.staff_permission(text) from public,anon;
revoke all on function public.staff_can_any(text[]) from public,anon;
grant execute on function public.staff_permission(text),public.staff_can_any(text[]) to authenticated;
