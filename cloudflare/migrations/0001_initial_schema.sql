-- 7DaysFitness Cloudflare D1 schema.
-- Generated from the complete Supabase schema.sql and its included dated migrations.
-- This creates an EMPTY Cloudflare database. It does not copy production data or change Supabase.
-- IDs remain opaque TEXT-like TEXT values; dates/times are stored as ISO text.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS auth_users (

  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  email_confirmed INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS auth_sessions (

  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS auth_sessions_user_idx ON auth_sessions(user_id);
CREATE INDEX IF NOT EXISTS auth_sessions_expiry_idx ON auth_sessions(expires_at);

CREATE TABLE IF NOT EXISTS members (

  id TEXT primary key DEFAULT (lower(hex(randomblob(16)))), name text not null, phone text not null,
  email text, plan text, join_date TEXT, expiry_date TEXT,
  status text not null default 'Active', created_at TEXT not null DEFAULT CURRENT_TIMESTAMP,
  user_id TEXT unique references auth_users(id) on delete set null,
  plan_id TEXT references plans(id) on delete set null,
  trainer_id TEXT references staff(id) on delete set null,
  goal text,
  emergency_name text,
  emergency_phone text,
  notes text,
  member_code text,
  qr_token text,
  photo_url text,
  date_of_birth TEXT,
  age integer check(age is null or age between 0 and 120),
  gender text,
  address text,
  start_date TEXT,
  freeze_start TEXT,
  freeze_end TEXT,
  frozen_days integer not null default 0,
  branch_id TEXT references branches(id) on delete set null,
  username text
);

CREATE TABLE IF NOT EXISTS staff (

  id TEXT primary key DEFAULT (lower(hex(randomblob(16)))), name text not null, phone text not null,
  email text, role text, salary REAL, created_at TEXT not null DEFAULT CURRENT_TIMESTAMP,
  user_id TEXT unique references auth_users(id) on delete set null,
  is_trainer INTEGER not null default false,
  specialty text,
  bio text,
  is_public INTEGER not null default false,
  status text not null default 'Active',
  photo_url text,
  date_of_birth TEXT,
  joining_date TEXT,
  address text,
  emergency_name text,
  emergency_phone text,
  salary_day integer check(salary_day is null or salary_day between 1 and 31),
  permissions TEXT not null default '{"members":true,"payments":true,"attendance":true,"classes":true,"leads":true,"notices":true,"notifications":true,"reports":false}',
  branch_id TEXT references branches(id) on delete set null,
  username text,
  website_sort integer
);

CREATE TABLE IF NOT EXISTS plans (

  id TEXT primary key DEFAULT (lower(hex(randomblob(16)))), name text not null,
  price REAL not null default 0, duration integer not null default 30,
  created_at TEXT not null DEFAULT CURRENT_TIMESTAMP,
  description text,
  features text,
  is_public INTEGER not null default true,
  is_active INTEGER not null default true,
  plan_type text not null default 'Custom',
  is_popular INTEGER not null default false,
  sort_order integer
);

CREATE TABLE IF NOT EXISTS settings (

  id integer primary key default 1 check (id=1), gym_name text not null default '7DaysFitness',
  phone text,
  email text,
  address text,
  hours text,
  whatsapp text,
  instagram text,
  show_management_menu INTEGER not null default true,
  whatsapp_provider text,
  whatsapp_sender_id text,
  hero_headline text,
  hero_subtext text,
  hero_image_url text,
  trial_heading text,
  trial_text text,
  trial_button_text text
);

CREATE TABLE IF NOT EXISTS profiles (

  id TEXT primary key references auth_users(id) on delete cascade,
  email text, full_name text, phone text,
  role text not null default 'member' check(role in ('owner','staff','member')),
  created_at TEXT not null DEFAULT CURRENT_TIMESTAMP,
  username text
);

CREATE TABLE IF NOT EXISTS payments (

  id TEXT primary key DEFAULT (lower(hex(randomblob(16)))),
  member_id TEXT not null references members(id) on delete cascade,
  amount REAL not null check(amount>=0), method text not null default 'Cash',
  paid_on TEXT not null DEFAULT (date('now')), period_start TEXT, period_end TEXT,
  note text, recorded_by TEXT references auth_users(id) on delete set null,
  created_at TEXT not null DEFAULT CURRENT_TIMESTAMP,
  payment_type text not null default 'Membership fee',
  total_fee REAL check(total_fee is null or total_fee>=0),
  due_amount REAL not null default 0 check(due_amount>=0),
  payment_status text not null default 'Full',
  receipt_no text
);

CREATE TABLE IF NOT EXISTS attendance (

  id TEXT primary key DEFAULT (lower(hex(randomblob(16)))),
  member_id TEXT not null references members(id) on delete cascade,
  checkin_date TEXT not null DEFAULT (date('now')),
  checked_in_at TEXT not null DEFAULT CURRENT_TIMESTAMP, checked_out_at TEXT,
  source text not null default 'Front desk',
  recorded_by TEXT references auth_users(id) on delete set null,
  unique(member_id,checkin_date)
);

CREATE TABLE IF NOT EXISTS classes (

  id TEXT primary key DEFAULT (lower(hex(randomblob(16)))), name text not null, description text,
  weekday integer not null check(weekday between 0 and 6),
  starts_at TEXT not null, ends_at TEXT,
  trainer_id TEXT references staff(id) on delete set null,
  capacity integer check(capacity is null or capacity>0),
  is_public INTEGER not null default true, is_active INTEGER not null default true,
  created_at TEXT not null DEFAULT CURRENT_TIMESTAMP,
  image_url text
);

CREATE TABLE IF NOT EXISTS class_bookings (

  id TEXT primary key DEFAULT (lower(hex(randomblob(16)))),
  class_id TEXT not null references classes(id) on delete cascade,
  member_id TEXT not null references members(id) on delete cascade,
  booking_date TEXT not null, status text not null default 'Booked',
  created_at TEXT not null DEFAULT CURRENT_TIMESTAMP, unique(class_id,member_id,booking_date)
);

CREATE TABLE IF NOT EXISTS leads (

  id TEXT primary key DEFAULT (lower(hex(randomblob(16)))), name text not null, phone text not null,
  email text, interest text, message text, preferred_date TEXT,
  status text not null default 'New', source text not null default 'Website',
  created_at TEXT not null DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS notices (

  id TEXT primary key DEFAULT (lower(hex(randomblob(16)))), title text not null, body text not null,
  audience text not null default 'all' check(audience in ('all','owner','staff','member')),
  is_public INTEGER not null default false, published INTEGER not null default true,
  created_at TEXT not null DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS tasks (

  id TEXT primary key DEFAULT (lower(hex(randomblob(16)))), title text not null, details text,
  assigned_to TEXT references staff(id) on delete set null,
  due_date TEXT, status text not null default 'Open',
  created_by TEXT references auth_users(id) on delete set null,
  created_at TEXT not null DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS membership_events (

  id TEXT primary key DEFAULT (lower(hex(randomblob(16)))),
  member_id TEXT not null references members(id) on delete cascade,
  event_type text not null, plan_id TEXT references plans(id) on delete set null,
  plan_name text, start_date TEXT, expiry_date TEXT, amount REAL,
  note text, created_by TEXT references auth_users(id) on delete set null,
  created_at TEXT not null DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS notifications (

  id TEXT primary key DEFAULT (lower(hex(randomblob(16)))),
  member_id TEXT references members(id) on delete cascade,
  channel text not null default 'WhatsApp' check(channel in ('WhatsApp','SMS','In-app')),
  notification_type text not null, title text not null, message text not null,
  phone text, status text not null default 'Queued' check(status in ('Queued','Opened','Sent','Failed','Cancelled')),
  scheduled_for TEXT, sent_at TEXT,
  created_by TEXT references auth_users(id) on delete set null,
  created_at TEXT not null DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS staff_attendance (

  id TEXT primary key DEFAULT (lower(hex(randomblob(16)))),
  staff_id TEXT not null references staff(id) on delete cascade,
  attendance_date TEXT not null DEFAULT (date('now')),
  checked_in_at TEXT not null DEFAULT CURRENT_TIMESTAMP, checked_out_at TEXT,
  source text not null default 'Manual',
  day_type text not null default 'Full day'
  check(day_type in ('Full day','Half day','Absent','Leave')),
  note text,
  unique(staff_id,attendance_date)
);

CREATE TABLE IF NOT EXISTS salary_payments (

  id TEXT primary key DEFAULT (lower(hex(randomblob(16)))),
  staff_id TEXT not null references staff(id) on delete cascade,
  amount REAL not null check(amount>=0), salary_month text not null,
  method text not null default 'Bank transfer', paid_on TEXT not null DEFAULT (date('now')),
  status text not null default 'Paid', receipt_no text, note text,
  created_by TEXT references auth_users(id) on delete set null,
  created_at TEXT not null DEFAULT CURRENT_TIMESTAMP,
  gross_amount REAL check(gross_amount is null or gross_amount>=0),
  deduction_amount REAL not null default 0 check(deduction_amount>=0),
  half_days REAL not null default 0 check(half_days>=0),
  absent_days REAL not null default 0 check(absent_days>=0)
);

CREATE TABLE IF NOT EXISTS branches (

  id TEXT primary key DEFAULT (lower(hex(randomblob(16)))), name text not null,
  address text, phone text, is_active INTEGER not null default true,
  created_at TEXT not null DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS diet_plans (

  id TEXT primary key DEFAULT (lower(hex(randomblob(16)))),
  member_id TEXT not null references members(id) on delete cascade,
  trainer_id TEXT references staff(id) on delete set null,
  title text not null, details text, calories integer,
  starts_on TEXT, ends_on TEXT, created_at TEXT not null DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS workout_plans (

  id TEXT primary key DEFAULT (lower(hex(randomblob(16)))),
  member_id TEXT not null references members(id) on delete cascade,
  trainer_id TEXT references staff(id) on delete set null,
  title text not null, details text, starts_on TEXT, ends_on TEXT,
  created_at TEXT not null DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS body_measurements (

  id TEXT primary key DEFAULT (lower(hex(randomblob(16)))),
  member_id TEXT not null references members(id) on delete cascade,
  measured_on TEXT not null DEFAULT (date('now')),
  weight_kg REAL, height_cm REAL, body_fat_pct REAL,
  chest_cm REAL, waist_cm REAL, arms_cm REAL, notes text,
  created_at TEXT not null DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS progress_photos (

  id TEXT primary key DEFAULT (lower(hex(randomblob(16)))),
  member_id TEXT not null references members(id) on delete cascade,
  photo_url text not null, photo_type text not null default 'Progress'
    check(photo_type in ('Before','After','Progress')),
  taken_on TEXT not null DEFAULT (date('now')),
  created_at TEXT not null DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS biometric_devices (

  id TEXT primary key DEFAULT (lower(hex(randomblob(16)))), name text not null,
  device_type text, branch_id TEXT references branches(id) on delete set null,
  is_active INTEGER not null default false, created_at TEXT not null DEFAULT CURRENT_TIMESTAMP
);

create unique index if not exists members_member_code_uidx on members(member_code);
create unique index if not exists members_qr_token_uidx on members(qr_token);
create index if not exists members_expiry_idx on members(expiry_date);
create index if not exists members_status_idx on members(status);
create unique index if not exists payments_receipt_uidx on payments(receipt_no);
create index if not exists payments_paid_on_idx on payments(paid_on);
create index if not exists payments_due_idx on payments(due_amount) where due_amount>0;
create index if not exists attendance_date_idx on attendance(checkin_date);
create index if not exists attendance_member_date_idx on attendance(member_id,checkin_date desc);
create index if not exists membership_events_member_idx on membership_events(member_id,created_at desc);
create index if not exists notifications_status_idx on notifications(status,scheduled_for);
create index if not exists notifications_member_idx on notifications(member_id,created_at desc);
create index if not exists staff_attendance_date_idx on staff_attendance(attendance_date);
create index if not exists salary_payments_month_idx on salary_payments(salary_month);
create unique index if not exists profiles_username_lower_idx on profiles(lower(username)) where username is not null;
create unique index if not exists members_username_lower_idx on members(lower(username)) where username is not null;
create unique index if not exists staff_username_lower_idx on staff(lower(username)) where username is not null;


-- Public-safe views retained from the Supabase schema.
CREATE VIEW IF NOT EXISTS staff_directory AS
  SELECT id,name,role,specialty,is_trainer,status FROM staff;
CREATE VIEW IF NOT EXISTS public_trainers AS
  SELECT id,name,specialty,bio,role,photo_url,website_sort FROM staff
  WHERE is_trainer=1 AND is_public=1 AND status='Active';
CREATE VIEW IF NOT EXISTS public_settings AS
  SELECT gym_name,phone,email,address,hours,whatsapp,instagram,show_management_menu,
    hero_headline,hero_subtext,hero_image_url,trial_heading,trial_text,trial_button_text
  FROM settings WHERE id=1;
CREATE VIEW IF NOT EXISTS public_plans AS
  SELECT id,name,price,duration,description,features,plan_type,is_popular,sort_order
  FROM plans WHERE is_public=1 AND is_active=1;
CREATE VIEW IF NOT EXISTS public_classes AS
  SELECT c.id,c.name,c.description,c.weekday,c.starts_at,c.ends_at,c.capacity,
    s.name AS trainer_name,c.image_url
  FROM classes c LEFT JOIN staff s ON s.id=c.trainer_id
  WHERE c.is_public=1 AND c.is_active=1;
CREATE VIEW IF NOT EXISTS public_notices AS
  SELECT id,title,body,created_at FROM notices WHERE published=1 AND is_public=1;
