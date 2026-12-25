-- Run in Supabase SQL Editor (also included at end of schema.sql).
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
