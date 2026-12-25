# 7DaysFitness — website + gym management software

Public website (home, classes, plans, trainers, free-trial visit) plus a
management app at `/app/` for the **owner, staff and members**, backed by
Supabase. Static HTML/CSS/JS — deploy the repo as-is (e.g. Vercel / GitHub Pages).

## What each role gets

- **Owner:** dashboard (total/active/expired members, today's attendance,
  today's new registrations, today's collection, monthly revenue, pending
  payments, upcoming expiry), complete member management (photo, mobile,
  age/DOB, gender, address, joining date, plan, emergency contact, Member ID,
  active/inactive, profile & full history), monthly / 3 / 6 / yearly / custom
  plans, renewal, freeze/hold, expired tracking, QR + manual attendance
  (today present, history, monthly report, last visit), payments
  (cash/UPI/online, full/partial/pending, auto receipt print/download,
  refunds, daily/monthly collection), trainer & staff management (profiles,
  staff attendance, assigned members, salary records/payments, owner-controlled
  roles & permissions), classes, leads, notices, notifications, tasks,
  reports + CSV downloads, gym settings.
- **Staff:** QR/manual attendance, member lookup/add/edit, payments + receipts,
  classes, leads, notices, notifications, tasks, own staff profile/attendance/
  assigned members/salary records. Owner appoints each staff member's tasks/permissions
  (members/payments/attendance/plans/classes/leads/notices/notifications/
  tasks/reports), enforced in UI + RLS. Staff can edit members only with
  Members permission; never other staff, salaries, settings, or deletes.
  Owner marks half day/absent; salary payable auto-deducts (salary/30 ×
  half-day 0.5 / absent 1).
- **Member:** own plan + days left, Member ID + downloadable QR for attendance,
  trainer, payments/pending/receipts, attendance history, class booking
  (capacity-checked), notices, notifications, view-only profile details (owner/authorised staff edit).
  Members can only ever read their own records (enforced by RLS, not just UI).
- **Notifications:** membership expiry, payment due, renewal and birthday
  reminders generated from real records, with ready WhatsApp (`wa.me`) and SMS
  links plus a saved queue/log. Honest limit: automatic sending needs a
  WhatsApp/SMS provider account — without one, staff tap WhatsApp/SMS to send
  from their phone and mark sent in the log.
- **Downloadable software (PWA):** only `/app/` is installable
  (`manifest.webmanifest` scope `/app/`, install button on login/software,
  not forced on the public website). Install once, persistent login, offline shell;
  live gym data always loads from Supabase (never stale-cached). Members/
  payments/attendance/staff/salary/notifications export as CSV; receipts and
  member QR download/print.
- **Public:** live plans/classes/trainers/notices/contact from the database;
  the free-trial form saves a lead that appears in the app. Example content
  stays only until real plans/trainers are added and marked public.

Real login only — no demo bypass in production.

## One-time setup

1. **Database:** Supabase → SQL Editor → paste all of `supabase/schema.sql`
   (same file as `supabase/20261225_roles_management.sql`) → Run.
   It is idempotent — safe to re-run. It creates/extends tables, role
   profiles, member photo/ID/QR/freeze fields, membership events, payments
   (partial/pending/receipt/refund), QR attendance, classes/bookings, leads,
   notices, notifications queue, tasks, staff attendance, salary payments,
   public-safe views and RLS policies, and removes the old
   "any signed-in user can do everything" policy.
2. **Turn off public sign-up:** Authentication → Sign In / Providers →
   turn off "Allow new users to sign up".
3. **Deploy account-creation function (once):**
   `supabase functions deploy create-gym-user`
   (Supabase CLI linked to this project). It verifies the caller is owner
   and uses the server-side service-role key — never put that key in the app.
   Then owner uses **Create staff login / Create member login** in the app:
   username like `z@7daysfitness` (mapped to Auth email
   `z@7daysfitness.local`) + password owner decides + permissions for staff.
   Manual fallback: Authentication → Users → Add user with that mapped email,
   Auto Confirm, and same username in the staff/member record.
4. **Make the owner** (SQL Editor, once, with the owner's login email):
   `update public.profiles set role='owner' where lower(email)=lower('owner@example.com');`
5. **Deploy** this repo (Vercel/GitHub Pages). `app/config.js` holds the
   Supabase URL + publishable key only — never put the `service_role` key here.

## Input → saved → shown

| Input | Saved in | Shown |
|---|---|---|
| Free-trial form | `leads` | App → Leads (call / convert to member) |
| Member + photo/ID/plan/trainer | `members` | Members, profile/history, QR attendance, expiry alerts |
| Renewal / freeze / unfreeze | `members` + `membership_events` | Member history, expiry, dashboard |
| Payment / partial / refund | `payments` | Receipt, pending fees, daily/monthly collection, reports |
| QR / manual check-in/out | `attendance` | Today present, history, monthly report, last visit |
| Staff check-in/out | `staff_attendance` | Staff page, staff profile, CSV |
| Salary payment | `salary_payments` | Owner salary records, staff own records |
| Staff role/permissions | `staff.permissions` | Staff navigation/access (owner-controlled) |
| Reminder queued/sent | `notifications` | Notification queue/log, member notifications |
| Class + trainer | `classes` | Website schedule, member booking |
| Class booking | `class_bookings` | Member bookings, staff booked count |
| Plan (public) | `plans` | Website Plans page, member forms |
| Trainer (public) | `staff` via `public_trainers` view | Website Trainers page |
| Notice | `notices` | Member/staff app, website if public |
| Task | `tasks` | Staff tasks |
| Gym settings | `settings` via `public_settings` view | Website contact/hours, app header |
| Member profile edit | `members` via RPC | Member profile, staff lookup |

Public views expose only safe columns — salaries, member data and staff
phone/email are never readable by the public or by members.

## Roadmap (later phase — not yet active, no fake claims)

Core priority order: Dashboard → Members → Plans → Attendance → Payments →
Expiry reminders → Reports & Analytics → Trainer & Staff.

Coming later, schema-ready hooks already in SQL (`branches`, `diet_plans`,
`workout_plans`, `body_measurements`, `progress_photos`,
`biometric_devices`, WhatsApp provider settings) but **UI not built yet**:

- Diet plans + workout plans per member/trainer
- Body measurements + before/after progress photos
- WhatsApp automation (needs provider account/API; today: ready-to-send
  WhatsApp/SMS links + queue/log)
- Biometric attendance devices (today: QR + manual attendance)
- Multiple branches (today: single gym; `branch_id` hooks ready)


## Public website Menu button

Owner → Settings → **Public website Menu button** can show/hide the Menu button (with **Gym Management** login) on the public website. The choice is saved in `settings.show_management_menu` and exposed only as a boolean through `public_settings`; direct `/app/` access always remains available. Run the updated `supabase/schema.sql` (or `supabase/20261226_public_menu_visibility.sql`) once.


## Website Editor
Owner login → **Website Editor**: edit plans (price/features/Popular/order), trainers (name/role/bio/photo upload), classes, notices, hero headline/subtext/image, trial text, contact/address/hours and Menu visibility. Staff can use it only if owner enables **Website Editor** permission for them. Run updated `supabase/schema.sql` (or `supabase/20261226_website_editor.sql`) once — it creates the public `website-images` Storage bucket + policies. Public pages read live Supabase views and fall back to built-in content until data/SQL is ready.
