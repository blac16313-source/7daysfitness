-- Public website Menu button visibility (owner-controlled).
alter table public.settings add column if not exists show_management_menu boolean not null default true;
update public.settings set show_management_menu=true where show_management_menu is null;
create or replace view public.public_settings as
  select gym_name,phone,email,address,hours,whatsapp,instagram,show_management_menu
  from public.settings where id=1;
grant select on public.public_settings to anon, authenticated;
