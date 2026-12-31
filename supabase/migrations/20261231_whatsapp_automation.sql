-- 20261231_whatsapp_automation.sql
-- WhatsApp automation backend for 7daysfitness (multi-gym).
--
-- Design notes (from live schema inspection 2026-12-31):
--  * Existing public.notifications (member_id, channel, notification_type,
--    title, message, phone, status Queued/Opened/Sent, scheduled_for,
--    sent_at, gym_id) is the in-app queue/log the current UI reads.
--    It has no dedupe key, provider id, template or rule concept, so the
--    automation queue lives in wa_messages and every queued wa_message is
--    MIRRORED into notifications (notifications.wa_message_id) so the
--    existing Notifications page and member-own view keep working.
--  * Existing public.communication_log (member_id/lead_id, channel, note,
--    next_follow_up, gym_id) stays the human CRM log; the Edge Function
--    adds one row there only when a WhatsApp message is actually sent.
--  * members: phone, date_of_birth, join_date/start_date, expiry_date,
--    plan (text) + plan_id, status Active/Expired/..., category
--    Regular/VIP/PT/GroupX/Sports, is_blocked, deleted_at.
--  * payments: amount, total_fee, due_amount, payment_status, period_start,
--    period_end, paid_on. Pending due mirrors app.js pendingOf():
--    latest payment per (member, period_start, period_end), Refunds
--    excluded, sum of due_amount.
--  * leads: name, phone, status, follow_up_date, created_at, interest.
--  * settings already has whatsapp/whatsapp_provider/whatsapp_sender_id/
--    whatsapp_template (all empty live) but is client-readable, so Meta
--    credentials do NOT go there. They live in wa_settings, which has RLS
--    enabled with NO authenticated policies and no grants to
--    anon/authenticated: only the service role (Edge Function) can read
--    the token. Clients only ever see masked status via
--    wa_connection_status() / the whatsapp-send Edge Function.
--  * pg_cron is NOT installed on this project (only pgcrypto, uuid-ossp,
--    supabase_vault, pg_stat_statements). Scheduler setup is a separate
--    step; see backend README. wa_generate_all_gyms() is the entry point
--    a cron job would call.
--
-- Idempotent: safe to re-run. Does not delete or rewrite member/payment
-- data; only adds two opt-in columns with defaults.

begin;

-- ---------------------------------------------------------------- opt-in
alter table public.members
  add column if not exists whatsapp_opt_in boolean not null default true,
  add column if not exists whatsapp_opt_out_at timestamptz;

alter table public.leads
  add column if not exists whatsapp_opt_in boolean not null default true,
  add column if not exists whatsapp_opt_out_at timestamptz;

-- ---------------------------------------------------------------- tables
create table if not exists public.wa_templates (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms(id) on delete cascade,
  key text not null,
  name text not null,
  body text not null,
  variables jsonb not null default '[]'::jsonb,
  is_active boolean not null default true,
  -- When set, the Edge Function sends a Meta-approved template message
  -- (required outside the 24h customer-service window) using this name;
  -- body/variables above are the local rendering + parameter order.
  meta_template_name text,
  meta_language text not null default 'en',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (gym_id, key)
);

create table if not exists public.wa_rules (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms(id) on delete cascade,
  template_id uuid references public.wa_templates(id) on delete set null,
  template_key text not null,
  trigger_type text not null check (trigger_type in (
    'due_before','due_on','due_after',
    'expiry_before','expiry_after',
    'birthday','welcome','enquiry_followup','notice_broadcast')),
  offset_days integer not null default 0 check (offset_days >= 0 and offset_days <= 365),
  send_time time not null default '10:00',
  segment text not null default 'all',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (gym_id, trigger_type, offset_days, template_key, segment)
);

create table if not exists public.wa_messages (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms(id) on delete cascade,
  member_id uuid references public.members(id) on delete set null,
  lead_id uuid references public.leads(id) on delete set null,
  rule_id uuid references public.wa_rules(id) on delete set null,
  template_id uuid references public.wa_templates(id) on delete set null,
  template_key text,
  phone text not null,
  rendered_text text not null,
  template_params jsonb not null default '[]'::jsonb,
  status text not null default 'queued' check (status in (
    'queued','sent','failed','skipped_optout','skipped_duplicate')),
  dedupe_key text not null unique,
  scheduled_for timestamptz not null default now(),
  sent_at timestamptz,
  provider_message_id text,
  error text,
  attempts integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists wa_messages_queue_idx
  on public.wa_messages (gym_id, status, scheduled_for);
create index if not exists wa_messages_member_idx
  on public.wa_messages (member_id, created_at desc);

-- Credentials: token is server-side only (see header). No client policies.
create table if not exists public.wa_settings (
  gym_id uuid primary key references public.gyms(id) on delete cascade,
  phone_number_id text,
  waba_id text,
  sender_number text,
  access_token text,
  is_connected boolean not null default false,
  connected_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Mirror link into the existing in-app notifications queue/log.
alter table public.notifications
  add column if not exists wa_message_id uuid
    references public.wa_messages(id) on delete set null;
create unique index if not exists notifications_wa_message_uidx
  on public.notifications (wa_message_id) where wa_message_id is not null;

-- ---------------------------------------------------------------- helpers
create or replace function public.wa_touch_updated_at() returns trigger
language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

drop trigger if exists wa_templates_touch on public.wa_templates;
create trigger wa_templates_touch before update on public.wa_templates
  for each row execute function public.wa_touch_updated_at();
drop trigger if exists wa_rules_touch on public.wa_rules;
create trigger wa_rules_touch before update on public.wa_rules
  for each row execute function public.wa_touch_updated_at();
drop trigger if exists wa_messages_touch on public.wa_messages;
create trigger wa_messages_touch before update on public.wa_messages
  for each row execute function public.wa_touch_updated_at();
drop trigger if exists wa_settings_touch on public.wa_settings;
create trigger wa_settings_touch before update on public.wa_settings
  for each row execute function public.wa_touch_updated_at();

-- Same normalisation as app.js waLink(): digits, drop leading 0,
-- 10-digit Indian numbers get the 91 country code.
create or replace function public.wa_normalize_phone(p text) returns text
language sql immutable as $$
  select case
    when d = '' then null
    when length(d) = 10 then '91' || d
    when length(d) between 11 and 15 then d
    else null end
  from (select regexp_replace(coalesce(p,''), '\D', '', 'g') as raw) s,
       lateral (select case when raw like '0%' then substr(raw,2) else raw end as d) t
$$;

create or replace function public.wa_render(p_body text, p_vars jsonb)
returns text language plpgsql immutable as $$
declare v_key text; v_out text := coalesce(p_body,'');
begin
  for v_key in select jsonb_object_keys(coalesce(p_vars,'{}'::jsonb)) loop
    v_out := replace(v_out, '{' || v_key || '}',
                     coalesce(p_vars ->> v_key, ''));
  end loop;
  return v_out;
end $$;

create or replace function public.wa_money(p numeric) returns text
language sql immutable as $$
  select case when p is null then '0'
              when p = trunc(p) then trunc(p)::bigint::text
              else to_char(round(p,2), 'FM999999990.00') end
$$;

-- Pending due, mirroring app.js pendingOf()/latestDuePayments():
-- latest non-Refund payment per (period_start, period_end), sum due_amount.
create or replace function public.wa_member_due(p_member_id uuid)
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(sum(due_amount), 0) from (
    select distinct on (period_start, period_end) due_amount
    from public.payments
    where member_id = p_member_id and payment_type <> 'Refund'
    order by period_start, period_end, created_at desc, paid_on desc
  ) latest
$$;

-- Privileged = service role (Edge Function) or a direct DB session
-- (cron / management SQL). Anon/authenticated RPC callers never qualify:
-- they carry a JWT role claim and session_user = authenticator.
create or replace function public.wa_is_privileged() returns boolean
language sql stable as $$
  select coalesce(auth.role(), '') = 'service_role'
      or (auth.uid() is null and session_user in ('postgres','supabase_admin'))
$$;

-- Owner/super of the JWT gym, or staff with the notifications permission.
-- is_owner() already covers an active super admin switched into the gym.
create or replace function public.wa_can_manage(p_gym_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.wa_is_privileged()
      or (p_gym_id = public.current_gym_id()
          and (public.is_owner() or public.staff_permission('notifications')))
$$;

create or replace function public.wa_segment_match(
  p_segment text, p_status text, p_category text,
  p_expiry date, p_date date) returns boolean
language sql immutable as $$
  select case lower(coalesce(nullif(p_segment,''),'all'))
    when 'all' then true
    when 'active' then p_status = 'Active' and (p_expiry is null or p_expiry >= p_date)
    when 'expired' then p_status = 'Expired' or (p_expiry is not null and p_expiry < p_date)
    when 'vip' then upper(coalesce(p_category,'')) = 'VIP'
    when 'pt' then upper(coalesce(p_category,'')) = 'PT'
    else lower(coalesce(p_category,'')) = lower(p_segment)
  end
$$;

-- ---------------------------------------------------------------- seeding
-- Default templates + rules for one gym. Called for every existing gym
-- below; the frontend/gym-admin should call it when a new gym is created.
create or replace function public.wa_seed_defaults(p_gym_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_templates int; v_rules int;
begin
  if not public.wa_can_manage(p_gym_id) then
    raise exception 'Not allowed to manage WhatsApp for this gym' using errcode = '42501';
  end if;

  insert into public.wa_templates (gym_id, key, name, body, variables) values
    (p_gym_id,'welcome','Welcome message',
     'Hi {name}, welcome to {gym}! Your {plan} membership is active till {expiry_date}. See you at the gym!',
     '["name","gym","plan","expiry_date"]'),
    (p_gym_id,'birthday','Birthday wish',
     'Happy Birthday {name}! Wishing you a strong and healthy year from {gym}.',
     '["name","gym"]'),
    (p_gym_id,'festival','Festival greeting',
     'Hi {name}, {gym} wishes you and your family a very Happy {festival}! Stay fit, stay happy.',
     '["name","gym","festival"]'),
    (p_gym_id,'notice','Notice broadcast',
     'Hi {name}, {notice} - {gym}',
     '["name","notice","gym"]'),
    (p_gym_id,'due_reminder','Payment due reminder',
     'Hi {name}, pending fees of Rs {due_amount} are due at {gym} for your {plan} membership. Please clear at the front desk. Thank you!',
     '["name","due_amount","gym","plan"]'),
    (p_gym_id,'expiry_reminder','Membership expiry reminder',
     'Hi {name}, your {plan} membership at {gym} expires on {expiry_date}. Renew to continue training without a break.',
     '["name","plan","gym","expiry_date"]'),
    (p_gym_id,'payment_receipt','Payment receipt / thank-you',
     'Hi {name}, thank you! We received Rs {amount} at {gym}. Pending balance: Rs {due_amount}. Membership valid till {expiry_date}.',
     '["name","amount","gym","due_amount","expiry_date"]'),
    (p_gym_id,'enquiry_followup','Enquiry follow-up',
     'Hi {name}, thanks for enquiring at {gym}. Would you like to book your free trial session? Reply here and we will fix a time for you.',
     '["name","gym"]')
  on conflict (gym_id, key) do nothing;
  get diagnostics v_templates = row_count;

  insert into public.wa_rules
    (gym_id, template_id, template_key, trigger_type, offset_days, send_time, segment)
  select p_gym_id, t.id, r.template_key, r.trigger_type, r.offset_days,
         r.send_time, r.segment
  from (values
    ('welcome','welcome',0,'10:00'::time,'all'),
    ('birthday','birthday',0,'09:00'::time,'all'),
    ('due_reminder','due_before',3,'10:00'::time,'all'),
    ('due_reminder','due_on',0,'10:00'::time,'all'),
    ('due_reminder','due_after',3,'10:00'::time,'all'),
    ('expiry_reminder','expiry_before',7,'10:00'::time,'all'),
    ('expiry_reminder','expiry_before',1,'10:00'::time,'all'),
    ('expiry_reminder','expiry_after',1,'10:00'::time,'all'),
    ('enquiry_followup','enquiry_followup',1,'11:00'::time,'all'),
    ('notice','notice_broadcast',0,'10:00'::time,'all')
  ) as r(template_key, trigger_type, offset_days, send_time, segment)
  join public.wa_templates t
    on t.gym_id = p_gym_id and t.key = r.template_key
  on conflict (gym_id, trigger_type, offset_days, template_key, segment) do nothing;
  get diagnostics v_rules = row_count;

  insert into public.wa_settings (gym_id) values (p_gym_id)
  on conflict (gym_id) do nothing;

  return jsonb_build_object('gym_id', p_gym_id,
    'templates_seeded', v_templates, 'rules_seeded', v_rules);
end $$;

-- ---------------------------------------------------------------- queueing
-- Single insert path for generate/broadcast/receipt. Returns one of
-- 'queued' | 'skipped_optout' | 'failed' | 'duplicate'.
-- Opt-outs and invalid phones are recorded as rows (visible in the log),
-- never silently dropped; duplicates are stopped by the unique dedupe_key.
create or replace function public.wa_insert_message(
  p_gym_id uuid, p_member_id uuid, p_lead_id uuid,
  p_rule_id uuid, p_template_id uuid, p_template_key text,
  p_phone_raw text, p_opt_in boolean, p_rendered text,
  p_params jsonb, p_dedupe_key text, p_scheduled_for timestamptz,
  p_title text)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_phone text := public.wa_normalize_phone(p_phone_raw);
  v_status text; v_error text; v_id uuid;
begin
  if coalesce(p_opt_in, true) = false then
    v_status := 'skipped_optout'; v_error := 'whatsapp_opt_out';
  elsif v_phone is null then
    v_status := 'failed'; v_error := 'invalid_phone';
  else
    v_status := 'queued'; v_error := null;
  end if;

  insert into public.wa_messages
    (gym_id, member_id, lead_id, rule_id, template_id, template_key,
     phone, rendered_text, template_params, status, dedupe_key,
     scheduled_for, error)
  values
    (p_gym_id, p_member_id, p_lead_id, p_rule_id, p_template_id,
     p_template_key, coalesce(v_phone, coalesce(p_phone_raw,'')),
     p_rendered, coalesce(p_params,'[]'::jsonb), v_status, p_dedupe_key,
     p_scheduled_for, v_error)
  on conflict (dedupe_key) do nothing
  returning id into v_id;

  if v_id is null then return 'duplicate'; end if;

  -- Mirror queued messages into the existing in-app notifications log so
  -- the current Notifications page / member view shows them.
  if v_status = 'queued' then
    insert into public.notifications
      (gym_id, member_id, channel, notification_type, title, message,
       phone, status, scheduled_for, wa_message_id)
    values
      (p_gym_id, p_member_id, 'WhatsApp',
       coalesce(p_template_key,'WhatsApp'), coalesce(p_title,'WhatsApp message'),
       p_rendered, v_phone, 'Queued',
       (p_scheduled_for at time zone 'Asia/Kolkata')::date, v_id)
    on conflict (wa_message_id) where wa_message_id is not null do nothing;
  end if;

  return v_status;
end $$;

-- Template parameters in the template's declared variable order
-- (Meta template messages take positional body parameters).
create or replace function public.wa_template_params(
  p_variables jsonb, p_vars jsonb) returns jsonb
language sql immutable as $$
  select coalesce(jsonb_agg(coalesce(p_vars ->> v, '') order by ord), '[]'::jsonb)
  from jsonb_array_elements_text(coalesce(p_variables,'[]'::jsonb))
       with ordinality as e(v, ord)
$$;

-- ---------------------------------------------------------------- generate
-- Evaluate active rules for one gym/date and queue messages.
-- Trigger semantics (offset_days = N):
--   welcome           join_date/start_date is p_date or p_date-1 (once ever)
--   birthday          date_of_birth month/day matches p_date (29 Feb -> 28 Feb
--                     in non-leap years), once per year
--   expiry_before     expiry_date = p_date + N
--   expiry_after      expiry_date = p_date - N
--   due_before/on/after  pending due > 0 (pendingOf logic) and the due
--                     reference date (latest due payment period_end, else
--                     expiry_date) is p_date+N / p_date / p_date-N.
--                     due_on also fires when there is no reference date.
--   enquiry_followup  lead follow_up_date + N = p_date, or (no follow-up
--                     date) enquiry created date + N = p_date; leads whose
--                     status looks converted/lost/closed are skipped.
--   notice_broadcast  manual only (wa_broadcast_notice); skipped here.
-- Deleted/blocked members never get messages. Segment filters apply.
create or replace function public.generate_wa_messages(
  p_gym_id uuid,
  p_date date default (now() at time zone 'Asia/Kolkata')::date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_gym_name text;
  r record; c record;
  v_vars jsonb; v_outcome text; v_dedupe text;
  v_queued int := 0; v_optout int := 0; v_failed int := 0;
  v_dup int := 0; v_considered int := 0; v_rules int := 0;
begin
  if not public.wa_can_manage(p_gym_id) then
    raise exception 'Not allowed to generate WhatsApp messages for this gym'
      using errcode = '42501';
  end if;
  select name into v_gym_name from public.gyms where id = p_gym_id;
  if v_gym_name is null then
    raise exception 'Gym not found' using errcode = 'P0002';
  end if;

  for r in
    select ru.*, t.body as tpl_body, t.variables as tpl_variables,
           t.name as tpl_name
    from public.wa_rules ru
    join public.wa_templates t
      on t.gym_id = ru.gym_id and t.key = ru.template_key and t.is_active
    where ru.gym_id = p_gym_id and ru.is_active
      and ru.trigger_type <> 'notice_broadcast'
    order by ru.trigger_type, ru.offset_days
  loop
    v_rules := v_rules + 1;

    if r.trigger_type = 'enquiry_followup' then
      for c in
        select l.id as lead_id, null::uuid as member_id, l.name, l.phone,
               l.whatsapp_opt_in as opt_in, coalesce(l.interest,'membership') as plan,
               null::date as expiry_date, 0::numeric as due,
               null::numeric as last_amount, null::date as join_date
        from public.leads l
        where l.gym_id = p_gym_id
          and lower(coalesce(l.status,'')) not like '%convert%'
          and lower(coalesce(l.status,'')) not like '%lost%'
          and lower(coalesce(l.status,'')) not like '%clos%'
          and lower(coalesce(l.status,'')) not like '%dead%'
          and coalesce(l.follow_up_date,
                       (l.created_at at time zone 'Asia/Kolkata')::date)
              + r.offset_days = p_date
      loop
        v_considered := v_considered + 1;
        v_vars := jsonb_build_object(
          'name', c.name, 'gym', v_gym_name, 'plan', c.plan,
          'due_amount', '0', 'amount', '0', 'expiry_date', '');
        v_dedupe := p_gym_id || ':' || r.id || ':lead:' || c.lead_id
                    || ':' || p_date;
        v_outcome := public.wa_insert_message(
          p_gym_id, null, c.lead_id, r.id, r.template_id, r.template_key,
          c.phone, c.opt_in, public.wa_render(r.tpl_body, v_vars),
          public.wa_template_params(r.tpl_variables, v_vars), v_dedupe,
          (p_date + r.send_time) at time zone 'Asia/Kolkata', r.tpl_name);
        if v_outcome = 'queued' then v_queued := v_queued + 1;
        elsif v_outcome = 'skipped_optout' then v_optout := v_optout + 1;
        elsif v_outcome = 'failed' then v_failed := v_failed + 1;
        else v_dup := v_dup + 1; end if;
      end loop;
      continue;
    end if;

    for c in
      select m.id as member_id, null::uuid as lead_id, m.name, m.phone,
             m.whatsapp_opt_in as opt_in,
             coalesce(nullif(m.plan,''), pl.name, 'membership') as plan,
             m.expiry_date, m.status, m.category,
             coalesce(m.join_date, m.start_date) as join_date,
             public.wa_member_due(m.id) as due,
             (select p.amount from public.payments p
               where p.member_id = m.id and p.payment_type <> 'Refund'
               order by p.created_at desc, p.paid_on desc limit 1) as last_amount,
             (select max(p.period_end) from public.payments p
               where p.member_id = m.id and p.payment_type <> 'Refund'
                 and p.due_amount > 0) as due_ref
      from public.members m
      left join public.plans pl on pl.id = m.plan_id
      where m.gym_id = p_gym_id
        and m.deleted_at is null and not m.is_blocked
        and public.wa_segment_match(r.segment, m.status, m.category,
                                    m.expiry_date, p_date)
        and case r.trigger_type
          when 'welcome' then
            coalesce(m.join_date, m.start_date) between p_date - 1 and p_date
          when 'birthday' then
            m.date_of_birth is not null and (
              (extract(month from m.date_of_birth), extract(day from m.date_of_birth))
              = (extract(month from p_date), extract(day from p_date))
              or (extract(month from m.date_of_birth) = 2
                  and extract(day from m.date_of_birth) = 29
                  and extract(month from p_date) = 2
                  and extract(day from p_date) = 28
                  and extract(day from (make_date(extract(year from p_date)::int,3,1) - 1)) = 28))
          when 'expiry_before' then m.expiry_date = p_date + r.offset_days
          when 'expiry_after'  then m.expiry_date = p_date - r.offset_days
          when 'due_before' then public.wa_member_due(m.id) > 0
            and coalesce((select max(p.period_end) from public.payments p
                           where p.member_id = m.id
                             and p.payment_type <> 'Refund' and p.due_amount > 0),
                         m.expiry_date) = p_date + r.offset_days
          when 'due_on' then public.wa_member_due(m.id) > 0
            and coalesce((select max(p.period_end) from public.payments p
                           where p.member_id = m.id
                             and p.payment_type <> 'Refund' and p.due_amount > 0),
                         m.expiry_date, p_date) = p_date
          when 'due_after' then public.wa_member_due(m.id) > 0
            and coalesce((select max(p.period_end) from public.payments p
                           where p.member_id = m.id
                             and p.payment_type <> 'Refund' and p.due_amount > 0),
                         m.expiry_date) = p_date - r.offset_days
          else false end
    loop
      v_considered := v_considered + 1;
      v_vars := jsonb_build_object(
        'name', c.name, 'gym', v_gym_name, 'plan', c.plan,
        'due_amount', public.wa_money(c.due),
        'amount', public.wa_money(c.last_amount),
        'expiry_date', coalesce(to_char(c.expiry_date, 'DD Mon YYYY'), ''));
      v_dedupe := p_gym_id || ':' || r.id || ':member:' || c.member_id || ':'
        || case r.trigger_type
             when 'welcome' then coalesce(c.join_date, p_date)::text
             when 'birthday' then extract(year from p_date)::text
             else p_date::text end;
      v_outcome := public.wa_insert_message(
        p_gym_id, c.member_id, null, r.id, r.template_id, r.template_key,
        c.phone, c.opt_in, public.wa_render(r.tpl_body, v_vars),
        public.wa_template_params(r.tpl_variables, v_vars), v_dedupe,
        (p_date + r.send_time) at time zone 'Asia/Kolkata', r.tpl_name);
      if v_outcome = 'queued' then v_queued := v_queued + 1;
      elsif v_outcome = 'skipped_optout' then v_optout := v_optout + 1;
      elsif v_outcome = 'failed' then v_failed := v_failed + 1;
      else v_dup := v_dup + 1; end if;
    end loop;
  end loop;

  return jsonb_build_object(
    'gym_id', p_gym_id, 'date', p_date, 'rules_evaluated', v_rules,
    'considered', v_considered, 'queued', v_queued,
    'skipped_optout', v_optout, 'skipped_duplicate', v_dup,
    'failed', v_failed);
end $$;

-- Cron entry point: every active gym. Privileged callers only
-- (pg_cron runs as postgres; the Edge Function uses the service role).
create or replace function public.wa_generate_all_gyms(
  p_date date default (now() at time zone 'Asia/Kolkata')::date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare g record; v_results jsonb := '[]'::jsonb;
begin
  if not public.wa_is_privileged() then
    raise exception 'Privileged caller required' using errcode = '42501';
  end if;
  for g in select id from public.gyms where status = 'active' loop
    v_results := v_results || public.generate_wa_messages(g.id, p_date);
  end loop;
  return jsonb_build_object('date', p_date, 'gyms', v_results);
end $$;

-- ---------------------------------------------------------------- broadcast
-- Manual notice/festival broadcast to a segment:
-- all | active | expired | vip | pt | <category name>.
-- p_body overrides the template body (may use {name} {gym} {plan}
-- {expiry_date} {due_amount} {notice} {festival}); otherwise the
-- p_template_key template is rendered with p_notice / p_festival filled in.
-- Re-calling with the same p_broadcast_id is a no-op (dedupe).
create or replace function public.wa_broadcast_notice(
  p_gym_id uuid, p_segment text default 'all',
  p_body text default null, p_template_key text default 'notice',
  p_notice text default null, p_festival text default null,
  p_broadcast_id text default null,
  p_date date default (now() at time zone 'Asia/Kolkata')::date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_gym_name text; v_body text; v_variables jsonb; v_template_id uuid;
  v_title text; c record; v_vars jsonb; v_outcome text;
  v_broadcast text := coalesce(nullif(p_broadcast_id,''),
                               gen_random_uuid()::text);
  v_queued int := 0; v_optout int := 0; v_failed int := 0;
  v_dup int := 0; v_considered int := 0;
begin
  if not public.wa_can_manage(p_gym_id) then
    raise exception 'Not allowed to broadcast for this gym' using errcode = '42501';
  end if;
  select name into v_gym_name from public.gyms where id = p_gym_id;
  if v_gym_name is null then
    raise exception 'Gym not found' using errcode = 'P0002';
  end if;

  select id, body, variables, name into v_template_id, v_body, v_variables, v_title
  from public.wa_templates
  where gym_id = p_gym_id and key = p_template_key and is_active;
  if nullif(p_body,'') is not null then
    v_body := p_body;
    v_variables := '["name","gym","notice","festival"]'::jsonb;
    v_title := coalesce(v_title, 'Notice broadcast');
  end if;
  if v_body is null then
    raise exception 'Template % not found for this gym', p_template_key
      using errcode = 'P0002';
  end if;

  for c in
    select m.id as member_id, m.name, m.phone,
           m.whatsapp_opt_in as opt_in,
           coalesce(nullif(m.plan,''), pl.name, 'membership') as plan,
           m.expiry_date, public.wa_member_due(m.id) as due
    from public.members m
    left join public.plans pl on pl.id = m.plan_id
    where m.gym_id = p_gym_id
      and m.deleted_at is null and not m.is_blocked
      and public.wa_segment_match(p_segment, m.status, m.category,
                                  m.expiry_date, p_date)
  loop
    v_considered := v_considered + 1;
    v_vars := jsonb_build_object(
      'name', c.name, 'gym', v_gym_name, 'plan', c.plan,
      'due_amount', public.wa_money(c.due), 'amount', '0',
      'expiry_date', coalesce(to_char(c.expiry_date,'DD Mon YYYY'),''),
      'notice', coalesce(p_notice,''), 'festival', coalesce(p_festival,''));
    v_outcome := public.wa_insert_message(
      p_gym_id, c.member_id, null, null, v_template_id, p_template_key,
      c.phone, c.opt_in, public.wa_render(v_body, v_vars),
      public.wa_template_params(v_variables, v_vars),
      p_gym_id || ':broadcast:' || v_broadcast || ':member:' || c.member_id,
      now(), v_title);
    if v_outcome = 'queued' then v_queued := v_queued + 1;
    elsif v_outcome = 'skipped_optout' then v_optout := v_optout + 1;
    elsif v_outcome = 'failed' then v_failed := v_failed + 1;
    else v_dup := v_dup + 1; end if;
  end loop;

  return jsonb_build_object(
    'gym_id', p_gym_id, 'segment', p_segment,
    'broadcast_id', v_broadcast, 'considered', v_considered,
    'queued', v_queued, 'skipped_optout', v_optout,
    'skipped_duplicate', v_dup, 'failed', v_failed);
end $$;

-- Queue a payment receipt/thank-you for one payment (once per payment).
create or replace function public.wa_queue_payment_receipt(p_payment_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  p record; v_gym_name text; v_body text; v_variables jsonb;
  v_template_id uuid; v_vars jsonb; v_outcome text;
begin
  select pay.*, m.name as member_name, m.phone as member_phone,
         m.whatsapp_opt_in as opt_in, m.expiry_date,
         coalesce(nullif(m.plan,''), 'membership') as plan
    into p
  from public.payments pay
  join public.members m on m.id = pay.member_id
  where pay.id = p_payment_id;
  if p.id is null then
    raise exception 'Payment not found' using errcode = 'P0002';
  end if;
  if not public.wa_can_manage(p.gym_id) then
    raise exception 'Not allowed for this gym' using errcode = '42501';
  end if;
  select name into v_gym_name from public.gyms where id = p.gym_id;
  select id, body, variables into v_template_id, v_body, v_variables
  from public.wa_templates
  where gym_id = p.gym_id and key = 'payment_receipt' and is_active;
  v_body := coalesce(v_body,
    'Hi {name}, thank you! We received Rs {amount} at {gym}. Pending balance: Rs {due_amount}.');
  v_variables := coalesce(v_variables,
    '["name","amount","gym","due_amount","expiry_date"]'::jsonb);
  v_vars := jsonb_build_object(
    'name', p.member_name, 'gym', v_gym_name, 'plan', p.plan,
    'amount', public.wa_money(p.amount),
    'due_amount', public.wa_money(p.due_amount),
    'expiry_date', coalesce(to_char(p.expiry_date,'DD Mon YYYY'),''));
  v_outcome := public.wa_insert_message(
    p.gym_id, p.member_id, null, null, v_template_id, 'payment_receipt',
    p.member_phone, p.opt_in, public.wa_render(v_body, v_vars),
    public.wa_template_params(v_variables, v_vars),
    p.gym_id || ':receipt:' || p.id, now(), 'Payment receipt');
  return jsonb_build_object('payment_id', p.id, 'outcome', v_outcome);
end $$;

-- Masked connection status for clients. The token itself is never returned.
create or replace function public.wa_connection_status(p_gym_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s record;
begin
  if not (public.wa_is_privileged()
          or (p_gym_id = public.current_gym_id() and public.is_owner())) then
    raise exception 'Gym owner access required' using errcode = '42501';
  end if;
  select * into s from public.wa_settings where gym_id = p_gym_id;
  return jsonb_build_object(
    'gym_id', p_gym_id,
    'is_connected', coalesce(s.is_connected, false)
      and s.access_token is not null and s.phone_number_id is not null,
    'has_token', s.access_token is not null,
    'phone_number_id_masked', case when s.phone_number_id is null then null
      else '...' || right(s.phone_number_id, 4) end,
    'waba_id_masked', case when s.waba_id is null then null
      else '...' || right(s.waba_id, 4) end,
    'sender_number', s.sender_number,
    'connected_at', s.connected_at,
    'last_error', s.last_error);
end $$;

-- ---------------------------------------------------------------- RLS
alter table public.wa_templates enable row level security;
alter table public.wa_rules enable row level security;
alter table public.wa_messages enable row level security;
alter table public.wa_settings enable row level security;

drop policy if exists wa_templates_owner_all on public.wa_templates;
create policy wa_templates_owner_all on public.wa_templates
  for all to authenticated
  using (public.is_owner() and gym_id = public.current_gym_id())
  with check (public.is_owner() and gym_id = public.current_gym_id());
drop policy if exists wa_templates_staff_read on public.wa_templates;
create policy wa_templates_staff_read on public.wa_templates
  for select to authenticated
  using (public.staff_permission('notifications')
         and gym_id = public.current_gym_id());

drop policy if exists wa_rules_owner_all on public.wa_rules;
create policy wa_rules_owner_all on public.wa_rules
  for all to authenticated
  using (public.is_owner() and gym_id = public.current_gym_id())
  with check (public.is_owner() and gym_id = public.current_gym_id());
drop policy if exists wa_rules_staff_read on public.wa_rules;
create policy wa_rules_staff_read on public.wa_rules
  for select to authenticated
  using (public.staff_permission('notifications')
         and gym_id = public.current_gym_id());

drop policy if exists wa_messages_owner_all on public.wa_messages;
create policy wa_messages_owner_all on public.wa_messages
  for all to authenticated
  using (public.is_owner() and gym_id = public.current_gym_id())
  with check (public.is_owner() and gym_id = public.current_gym_id());
drop policy if exists wa_messages_staff on public.wa_messages;
create policy wa_messages_staff on public.wa_messages
  for all to authenticated
  using (public.staff_permission('notifications')
         and gym_id = public.current_gym_id())
  with check (public.staff_permission('notifications')
              and gym_id = public.current_gym_id());
drop policy if exists wa_messages_member_own on public.wa_messages;
create policy wa_messages_member_own on public.wa_messages
  for select to authenticated
  using (member_id = public.my_member_id()
         and gym_id = public.current_gym_id());

-- wa_settings: deliberately NO policies. With RLS on and no grants below,
-- anon/authenticated clients cannot read or write it at all (token safe).
-- Only the service role (Edge Function) and direct DB sessions reach it.

revoke all on public.wa_templates, public.wa_rules, public.wa_messages,
  public.wa_settings from anon, authenticated;
grant select, insert, update, delete
  on public.wa_templates, public.wa_rules, public.wa_messages to authenticated;
grant all on public.wa_templates, public.wa_rules, public.wa_messages,
  public.wa_settings to service_role;

revoke all on function public.wa_insert_message(uuid,uuid,uuid,uuid,uuid,text,text,boolean,text,jsonb,text,timestamptz,text),
  public.wa_member_due(uuid), public.wa_is_privileged(),
  public.wa_can_manage(uuid), public.wa_generate_all_gyms(date)
  from public, anon, authenticated;
grant execute on function public.wa_generate_all_gyms(date) to service_role;

revoke all on function public.generate_wa_messages(uuid,date),
  public.wa_broadcast_notice(uuid,text,text,text,text,text,text,date),
  public.wa_queue_payment_receipt(uuid),
  public.wa_connection_status(uuid),
  public.wa_seed_defaults(uuid)
  from public, anon;
grant execute on function public.generate_wa_messages(uuid,date),
  public.wa_broadcast_notice(uuid,text,text,text,text,text,text,date),
  public.wa_queue_payment_receipt(uuid),
  public.wa_connection_status(uuid),
  public.wa_seed_defaults(uuid)
  to authenticated, service_role;

-- Seed defaults for every existing gym (templates/rules/settings row only;
-- no messages are generated for real members by this migration).
do $$
declare g record;
begin
  for g in select id from public.gyms loop
    perform public.wa_seed_defaults(g.id);
  end loop;
end $$;

commit;
